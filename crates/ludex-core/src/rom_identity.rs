//! Byte-level ROM identification and canonical hashing.
//!
//! [`crate::rom`] trusts the file name: `Pokemon Emerald.gba` is a GBA ROM
//! whatever its bytes say. This module opens the file and reads at most the
//! first 64 KiB to recover what the cartridge or disc header actually
//! encodes: game code, internal title, region, revision and, for Nintendo 64,
//! the byte order of the dump.
//!
//! [`canonical_sha256`] hashes the same file after normalising the dump, so a
//! `.z64`, a `.v64` and a `.n64` copy of one cartridge produce the same
//! digest. Files are streamed in fixed-size chunks and are never loaded whole
//! into memory.
//!
//! Supported in this pass:
//!
//! - Nintendo 64 (`.z64`, `.v64`, `.n64`), in all three byte orders.
//! - Game Boy Advance (`.gba`).
//! - Nintendo DS (`.nds`).
//! - GameCube (`.gcm`, `.iso`), recognised by the disc magic at `0x1C`.
//! - Super Nintendo (`.sfc`, `.smc`, `.swc`, `.fig`), title only.
//!
//! NES, Game Boy / Color, Mega Drive, 3DS, Wii and the disc formats without a
//! fixed header (PlayStation, PSP) are left for a later pass.
//!
//! Every parser is bounds-checked: a truncated or forged header yields `None`
//! or a [`Confidence::Guess`], never a panic.

use std::fs::File;
use std::io::{self, ErrorKind, Read, Seek, SeekFrom};
use std::path::Path;

use sha2::{Digest, Sha256};

use crate::rom::{platform, Platform};

/// Bytes [`identify`] may read from the start of a file.
const HEAD_BYTES: u64 = 64 * 1024;

/// Read window used by [`canonical_sha256`]. A multiple of four keeps the
/// 32-bit N64 word swap aligned across chunk boundaries.
const STREAM_BYTES: usize = 64 * 1024;

/// Size of a complete N64 cartridge header.
const N64_HEADER_BYTES: usize = 0x40;

/// Size of an SNES internal title field.
const SNES_TITLE_BYTES: usize = 21;

/// Copier headers prepended by old backup units. A ROM carrying one has a
/// file size of `n * 1024 + 512`.
const SNES_COPIER_BYTES: u64 = 512;

/// Extensions [`identify`] opens. Anything else returns `Ok(None)` without
/// touching the file.
const SUPPORTED_EXTENSIONS: &[&str] = &[
    "z64", "v64", "n64", "gba", "nds", "gcm", "iso", "sfc", "smc", "swc", "fig",
];

/// Magic of a big-endian `.z64` dump.
const N64_MAGIC_BIG_ENDIAN: &[u8] = &[0x80, 0x37, 0x12, 0x40];
/// Magic of a byte-swapped `.v64` dump.
const N64_MAGIC_BYTE_SWAPPED: &[u8] = &[0x37, 0x80, 0x40, 0x12];
/// Magic of a word-swapped `.n64` dump.
const N64_MAGIC_WORD_SWAPPED: &[u8] = &[0x40, 0x12, 0x37, 0x80];
/// GameCube disc magic, read at offset `0x1C`.
const GAMECUBE_MAGIC: &[u8] = &[0xC2, 0x33, 0x9F, 0x3D];

/// How far [`RomIdentity`] can be trusted.
///
/// The variants are ordered from weakest to strongest, so
/// `identity.confidence >= Confidence::Likely` works as a filter.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Confidence {
    /// The extension matched but the header evidence is thin.
    Guess,
    /// A plausible internal header was found without a format-specific magic.
    Likely,
    /// A hard magic (N64, GameCube) or a valid cartridge game code matched.
    Certain,
}

/// The byte order of a Nintendo 64 dump.
///
/// [`canonical_sha256`] undoes the swap, so the digest is the same for all
/// three orders.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ByteOrder {
    /// `.z64`: big-endian, the order the console reads.
    BigEndian,
    /// `.v64`: every 16-bit word is byte-swapped.
    ByteSwapped,
    /// `.n64`: every 32-bit word is reversed.
    WordSwapped,
}

/// What a ROM header says about the game behind it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RomIdentity {
    /// Platform the header belongs to, taken from [`crate::rom::PLATFORMS`].
    pub platform: Platform,
    /// Game code (`NZLE`, `AXVE`, `GALE01`), ASCII-validated.
    pub game_code: Option<String>,
    /// Internal header title, trimmed and decoded lossily.
    pub title: Option<String>,
    /// Region label when the format encodes one (`USA`, `Japan`, `Europe`, …).
    pub region: Option<String>,
    /// Header revision byte, when it is present and not an erased `0xFF`.
    pub revision: Option<u8>,
    /// Dump byte order, only for Nintendo 64.
    pub byte_order: Option<ByteOrder>,
    /// How much the other fields can be trusted.
    pub confidence: Confidence,
}

/// Identifies a ROM from its header without reading the whole file.
///
/// At most the first 64 KiB are read. Unsupported extensions return
/// `Ok(None)` without opening the path; supported formats with a truncated or
/// implausible header also return `Ok(None)`.
///
/// # Errors
///
/// Returns the I/O error when the file cannot be opened or read.
pub fn identify(path: &Path) -> io::Result<Option<RomIdentity>> {
    let Some(extension) = extension(path) else {
        return Ok(None);
    };
    if !SUPPORTED_EXTENSIONS.contains(&extension.as_str()) {
        return Ok(None);
    }
    let mut file = File::open(path)?;
    let size = file.metadata()?.len();
    let head = read_head(&mut file)?;
    let identity = match extension.as_str() {
        "z64" | "v64" | "n64" => identify_n64(&head, &extension),
        "gba" => identify_gba(&head),
        "nds" => identify_nds(&head),
        "gcm" | "iso" => identify_gamecube(&head),
        "sfc" | "smc" | "swc" | "fig" => identify_snes(&head, size),
        _ => None,
    };
    Ok(identity)
}

/// Hashes the ROM in its canonical, dump-independent form.
///
/// | Format | Normalisation |
/// | --- | --- |
/// | N64 | byte and word swaps undone, so `.z64`, `.v64` and `.n64` agree |
/// | SNES | a 512-byte copier header is skipped |
/// | GBA, NDS, GameCube | raw byte stream |
///
/// The file is streamed in [`STREAM_BYTES`] chunks; it is never fully loaded
/// into memory. `Ok(None)` is returned for unsupported extensions and for a
/// `.gcm`/`.iso` without the GameCube disc magic (a plain `.iso` may be a
/// PlayStation disc, which has no rule here).
///
/// # Errors
///
/// Returns the I/O error when the file cannot be opened or read.
pub fn canonical_sha256(path: &Path) -> io::Result<Option<String>> {
    let Some(extension) = extension(path) else {
        return Ok(None);
    };
    match extension.as_str() {
        "z64" | "v64" | "n64" => {
            let Some(order) = n64_order(path, &extension)? else {
                return Ok(None);
            };
            let normalisation = match order {
                ByteOrder::BigEndian => Normalisation::Raw,
                ByteOrder::ByteSwapped => Normalisation::ByteSwap,
                ByteOrder::WordSwapped => Normalisation::WordSwap,
            };
            Ok(Some(sha256_stream(path, 0, normalisation)?))
        }
        "gba" | "nds" => Ok(Some(sha256_stream(path, 0, Normalisation::Raw)?)),
        "gcm" | "iso" => {
            if !gamecube_magic(path)? {
                return Ok(None);
            }
            Ok(Some(sha256_stream(path, 0, Normalisation::Raw)?))
        }
        "sfc" | "smc" | "swc" | "fig" => {
            let size = std::fs::metadata(path)?.len();
            let skip = if size % 1024 == SNES_COPIER_BYTES {
                SNES_COPIER_BYTES
            } else {
                0
            };
            Ok(Some(sha256_stream(path, skip, Normalisation::Raw)?))
        }
        _ => Ok(None),
    }
}

/// Lowercase extension of `path`, without the dot.
fn extension(path: &Path) -> Option<String> {
    path.extension()
        .map(|extension| extension.to_string_lossy().to_ascii_lowercase())
}

/// Reads at most [`HEAD_BYTES`] from the start of the file.
fn read_head(file: &mut File) -> io::Result<Vec<u8>> {
    let mut head = Vec::new();
    file.by_ref().take(HEAD_BYTES).read_to_end(&mut head)?;
    Ok(head)
}

/// Copies a `Platform` out of the static table.
///
/// The ids below are defined in [`crate::rom::PLATFORMS`]; a typo would be a
/// programming error, not a runtime condition.
fn platform_of(id: &str) -> Platform {
    *platform(id).expect("rom_identity references a platform that exists")
}

/// Returns the byte order encoded by an N64 magic, if any.
fn n64_byte_order(head: &[u8]) -> Option<ByteOrder> {
    let magic = head.get(..4)?;
    if magic == N64_MAGIC_BIG_ENDIAN {
        Some(ByteOrder::BigEndian)
    } else if magic == N64_MAGIC_BYTE_SWAPPED {
        Some(ByteOrder::ByteSwapped)
    } else if magic == N64_MAGIC_WORD_SWAPPED {
        Some(ByteOrder::WordSwapped)
    } else {
        None
    }
}

/// Byte order implied by the file extension, used when the magic is missing.
fn n64_extension_order(extension: &str) -> Option<ByteOrder> {
    match extension {
        "z64" => Some(ByteOrder::BigEndian),
        "v64" => Some(ByteOrder::ByteSwapped),
        "n64" => Some(ByteOrder::WordSwapped),
        _ => None,
    }
}

/// Resolves the N64 byte order from the magic first, the extension second.
fn n64_order(path: &Path, extension: &str) -> io::Result<Option<ByteOrder>> {
    let mut file = File::open(path)?;
    let mut magic = [0u8; 4];
    let read = read_chunk(&mut file, &mut magic)?;
    if read == magic.len() {
        if let Some(order) = n64_byte_order(&magic) {
            return Ok(Some(order));
        }
    }
    Ok(n64_extension_order(extension))
}

/// Returns the first [`N64_HEADER_BYTES`] normalised to big-endian.
fn normalise_n64_header(head: &[u8], order: ByteOrder) -> Option<[u8; N64_HEADER_BYTES]> {
    let source = head.get(..N64_HEADER_BYTES)?;
    let mut header = [0u8; N64_HEADER_BYTES];
    header.copy_from_slice(source);
    match order {
        ByteOrder::BigEndian => {}
        ByteOrder::ByteSwapped => swap_pairs(&mut header),
        ByteOrder::WordSwapped => swap_words(&mut header),
    }
    Some(header)
}

fn identify_n64(head: &[u8], extension: &str) -> Option<RomIdentity> {
    let magic_order = n64_byte_order(head);
    let order = magic_order.or_else(|| n64_extension_order(extension))?;
    let header = normalise_n64_header(head, order)?;

    let title = decode_title(header.get(0x20..0x34)?);
    let game_code = ascii_code(header.get(0x3B..0x3F)?);
    let region = header.get(0x3E).copied().and_then(region_from_letter);
    let revision = header
        .get(0x3F)
        .copied()
        .filter(|revision| *revision != 0xFF);

    let confidence = if magic_order.is_some() {
        Confidence::Certain
    } else if game_code.is_some() || title.is_some() {
        Confidence::Guess
    } else {
        return None;
    };

    Some(RomIdentity {
        platform: platform_of("n64"),
        game_code,
        title,
        region,
        revision,
        byte_order: Some(order),
        confidence,
    })
}

fn identify_gba(head: &[u8]) -> Option<RomIdentity> {
    // 0xC0 bytes cover the title, game code and revision fields.
    let header = head.get(..0xC0)?;
    identify_cartridge(
        "gba",
        &header[0xA0..0xAC],
        &header[0xAC..0xB0],
        header[0xBC],
    )
}

fn identify_nds(head: &[u8]) -> Option<RomIdentity> {
    // 0x20 bytes cover the title, game code and revision fields.
    let header = head.get(..0x20)?;
    identify_cartridge(
        "nds",
        &header[0x00..0x0C],
        &header[0x0C..0x10],
        header[0x1E],
    )
}

/// Shared GBA/NDS cartridge header parser.
fn identify_cartridge(
    platform_id: &str,
    title_bytes: &[u8],
    code_bytes: &[u8],
    revision: u8,
) -> Option<RomIdentity> {
    let title = decode_title(title_bytes);
    let game_code = ascii_code(code_bytes);
    if title.is_none() && game_code.is_none() {
        return None;
    }
    let region = game_code
        .as_deref()
        .and_then(|code| code.as_bytes().get(3).copied())
        .and_then(region_from_letter);
    let confidence = if game_code.is_some() {
        Confidence::Certain
    } else {
        Confidence::Likely
    };
    Some(RomIdentity {
        platform: platform_of(platform_id),
        game_code,
        title,
        region,
        revision: (revision != 0xFF).then_some(revision),
        byte_order: None,
        confidence,
    })
}

fn identify_gamecube(head: &[u8]) -> Option<RomIdentity> {
    let header = head.get(..0x20)?;
    if header.get(0x1C..0x20) != Some(GAMECUBE_MAGIC) {
        return None;
    }
    let game_code = ascii_code(header.get(0..6)?);
    let region = game_code
        .as_deref()
        .and_then(|code| code.as_bytes().get(3).copied())
        .and_then(region_from_letter);
    let revision = header.get(7).copied().filter(|revision| *revision != 0xFF);
    // The internal disc name is 0x3E0 bytes starting at 0x20, NUL-padded.
    let title = head.get(0x20..).and_then(|rest| {
        let end = rest.len().min(0x3E0);
        decode_title(&rest[..end])
    });
    let confidence = if game_code.is_some() {
        Confidence::Certain
    } else {
        Confidence::Likely
    };
    Some(RomIdentity {
        platform: platform_of("gamecube"),
        game_code,
        title,
        region,
        revision,
        byte_order: None,
        confidence,
    })
}

fn identify_snes(head: &[u8], size: u64) -> Option<RomIdentity> {
    let copier_header = size % 1024 == SNES_COPIER_BYTES;
    // A copier header moves the LoROM header to 0x81C0. A HiROM header would
    // land at 0x101C0, past the 64 KiB window, so such a file keeps a `None`
    // title in this pass.
    let title = if copier_header {
        snes_title(head, 0x7FC0 + SNES_COPIER_BYTES as usize).or_else(|| snes_title(head, 0x7FC0))
    } else {
        snes_title(head, 0x7FC0).or_else(|| snes_title(head, 0xFFC0))
    }?;
    Some(RomIdentity {
        platform: platform_of("snes"),
        game_code: None,
        title: Some(title),
        region: None,
        revision: None,
        byte_order: None,
        confidence: Confidence::Likely,
    })
}

/// Reads an SNES internal title at `offset`, accepting ASCII only.
fn snes_title(head: &[u8], offset: usize) -> Option<String> {
    let bytes = head.get(offset..offset.checked_add(SNES_TITLE_BYTES)?)?;
    let printable = bytes
        .iter()
        .all(|byte| *byte == 0 || (0x20..0x7F).contains(byte));
    if !printable {
        return None;
    }
    decode_title(bytes)
}

/// Decodes a fixed-size, NUL-padded title field.
fn decode_title(bytes: &[u8]) -> Option<String> {
    let end = bytes
        .iter()
        .position(|byte| *byte == 0)
        .unwrap_or(bytes.len());
    let decoded: String = String::from_utf8_lossy(&bytes[..end])
        .chars()
        .filter(|character| !character.is_control())
        .collect();
    let title = decoded.trim();
    (title.chars().count() >= 2).then(|| title.to_string())
}

/// Validates a fixed-size, all-ASCII game code field.
fn ascii_code(bytes: &[u8]) -> Option<String> {
    if bytes.is_empty() || !bytes.iter().all(|byte| byte.is_ascii_alphanumeric()) {
        return None;
    }
    Some(String::from_utf8_lossy(bytes).into_owned())
}

/// Maps the region letter shared by N64, GBA, NDS and GameCube game codes.
fn region_from_letter(letter: u8) -> Option<String> {
    let label = match letter {
        b'E' => "USA",
        b'J' => "Japan",
        b'P' => "Europe",
        b'D' => "Germany",
        b'F' => "France",
        b'I' => "Italy",
        b'S' => "Spain",
        b'H' => "Netherlands",
        b'X' | b'Y' => "Europe",
        b'U' => "Australia",
        b'K' => "Korea",
        b'C' => "China",
        b'R' => "Russia",
        b'W' => "Taiwan",
        b'A' => "Asia",
        _ => return None,
    };
    Some(label.to_string())
}

/// In-stream transformation applied before hashing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Normalisation {
    /// Hash the bytes as they are.
    Raw,
    /// Swap the two bytes of every 16-bit word.
    ByteSwap,
    /// Reverse the four bytes of every 32-bit word.
    WordSwap,
}

/// True when the file starts with the GameCube disc magic at `0x1C`.
fn gamecube_magic(path: &Path) -> io::Result<bool> {
    let mut file = File::open(path)?;
    let mut header = [0u8; 0x20];
    let read = read_chunk(&mut file, &mut header)?;
    Ok(read == header.len() && header.get(0x1C..0x20) == Some(GAMECUBE_MAGIC))
}

/// SHA-256 of `path` from `skip`, after applying `normalisation`.
fn sha256_stream(path: &Path, skip: u64, normalisation: Normalisation) -> io::Result<String> {
    let mut file = File::open(path)?;
    if skip > 0 {
        file.seek(SeekFrom::Start(skip))?;
    }
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; STREAM_BYTES];
    loop {
        let read = read_chunk(&mut file, &mut buffer)?;
        if read == 0 {
            break;
        }
        let chunk = &mut buffer[..read];
        match normalisation {
            Normalisation::Raw => {}
            Normalisation::ByteSwap => swap_pairs(chunk),
            Normalisation::WordSwap => swap_words(chunk),
        }
        hasher.update(chunk);
    }
    Ok(hex::encode(hasher.finalize()))
}

/// Fills `buffer` unless the file ends first.
fn read_chunk(file: &mut File, buffer: &mut [u8]) -> io::Result<usize> {
    let mut filled = 0;
    while filled < buffer.len() {
        match file.read(&mut buffer[filled..]) {
            Ok(0) => break,
            Ok(read) => filled += read,
            Err(error) if error.kind() == ErrorKind::Interrupted => {}
            Err(error) => return Err(error),
        }
    }
    Ok(filled)
}

fn swap_pairs(bytes: &mut [u8]) {
    for pair in bytes.as_chunks_mut::<2>().0 {
        pair.swap(0, 1);
    }
}

fn swap_words(bytes: &mut [u8]) {
    for word in bytes.as_chunks_mut::<4>().0 {
        word.reverse();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    use sha2::{Digest, Sha256};

    const N64_TITLE: &str = "TEST N64 GAME";

    fn tempdir() -> tempfile::TempDir {
        tempfile::tempdir().expect("temp dir")
    }

    fn write(dir: &tempfile::TempDir, name: &str, bytes: &[u8]) -> PathBuf {
        let path = dir.path().join(name);
        std::fs::write(&path, bytes).expect("write fixture");
        path
    }

    /// Big-endian synthetic N64 image with a deterministic body.
    fn n64_body(len: usize) -> Vec<u8> {
        assert!(len >= N64_HEADER_BYTES);
        let mut body = vec![0u8; len];
        body[..4].copy_from_slice(N64_MAGIC_BIG_ENDIAN);
        body[8..12].copy_from_slice(&[0x80, 0x00, 0x04, 0x00]);
        body[0x20..0x2D].copy_from_slice(N64_TITLE.as_bytes());
        body[0x2D..0x34].fill(b' ');
        body[0x3B..0x3F].copy_from_slice(b"NZLE");
        body[0x3F] = 2;
        for (index, byte) in body[N64_HEADER_BYTES..].iter_mut().enumerate() {
            *byte = (index % 251) as u8;
        }
        body
    }

    fn byte_swap(bytes: &[u8]) -> Vec<u8> {
        let mut swapped = bytes.to_vec();
        swap_pairs(&mut swapped);
        swapped
    }

    fn word_swap(bytes: &[u8]) -> Vec<u8> {
        let mut swapped = bytes.to_vec();
        swap_words(&mut swapped);
        swapped
    }

    fn sha256(bytes: &[u8]) -> String {
        hex::encode(Sha256::digest(bytes))
    }

    #[test]
    fn n64_byte_orders_share_one_canonical_hash() {
        let dir = tempdir();
        let z64 = n64_body(0x2000);
        let v64 = byte_swap(&z64);
        let n64 = word_swap(&z64);
        let z64_path = write(&dir, "game.z64", &z64);
        let v64_path = write(&dir, "game.v64", &v64);
        let n64_path = write(&dir, "game.n64", &n64);

        let hashes: Vec<String> = [&z64_path, &v64_path, &n64_path]
            .into_iter()
            .map(|path| canonical_sha256(path).unwrap().expect("canonical hash"))
            .collect();

        assert_eq!(hashes[0], sha256(&z64));
        assert_eq!(hashes[1], hashes[0]);
        assert_eq!(hashes[2], hashes[0]);
        assert_ne!(hashes[1], sha256(&v64), "the swap must be undone");
    }

    #[test]
    fn n64_extracts_header_fields_in_every_byte_order() {
        let dir = tempdir();
        let z64 = n64_body(0x2000);
        let cases = [
            ("game.z64", z64.clone(), ByteOrder::BigEndian),
            ("game.v64", byte_swap(&z64), ByteOrder::ByteSwapped),
            ("game.n64", word_swap(&z64), ByteOrder::WordSwapped),
        ];
        for (name, bytes, order) in cases {
            let path = write(&dir, name, &bytes);
            let identity = identify(&path).unwrap().expect("identified");
            assert_eq!(identity.platform.id, "n64");
            assert_eq!(identity.game_code.as_deref(), Some("NZLE"));
            assert_eq!(identity.title.as_deref(), Some(N64_TITLE));
            assert_eq!(identity.region.as_deref(), Some("USA"));
            assert_eq!(identity.revision, Some(2));
            assert_eq!(identity.byte_order, Some(order));
            assert_eq!(identity.confidence, Confidence::Certain);
        }
    }

    #[test]
    fn n64_hash_streams_across_chunk_boundaries() {
        let dir = tempdir();
        // One full window plus an odd tail, so the last swap is partial.
        let z64 = n64_body(STREAM_BYTES + 0x1003);
        let v64 = byte_swap(&z64);
        let z64_path = write(&dir, "big.z64", &z64);
        let v64_path = write(&dir, "big.v64", &v64);
        assert_eq!(canonical_sha256(&z64_path).unwrap().unwrap(), sha256(&z64));
        assert_eq!(
            canonical_sha256(&v64_path).unwrap().unwrap(),
            canonical_sha256(&z64_path).unwrap().unwrap()
        );
    }

    #[test]
    fn n64_magic_overrides_a_misleading_extension() {
        let dir = tempdir();
        let z64 = n64_body(0x2000);
        let mislabeled = write(&dir, "game.v64", &z64);
        let plain = write(&dir, "game.z64", &z64);
        let identity = identify(&mislabeled).unwrap().expect("identified");
        assert_eq!(identity.byte_order, Some(ByteOrder::BigEndian));
        assert_eq!(
            canonical_sha256(&mislabeled).unwrap(),
            canonical_sha256(&plain).unwrap()
        );
    }

    #[test]
    fn gba_extracts_header_and_hashes_raw() {
        let dir = tempdir();
        let mut rom = vec![0u8; 0x200];
        rom[0xA0..0xAC].copy_from_slice(b"TEST GAME\0\0\0");
        rom[0xAC..0xB0].copy_from_slice(b"AXVE");
        rom[0xBC] = 3;
        let path = write(&dir, "emerald.gba", &rom);

        let identity = identify(&path).unwrap().expect("gba");
        assert_eq!(identity.platform.id, "gba");
        assert_eq!(identity.game_code.as_deref(), Some("AXVE"));
        assert_eq!(identity.title.as_deref(), Some("TEST GAME"));
        assert_eq!(identity.region.as_deref(), Some("USA"));
        assert_eq!(identity.revision, Some(3));
        assert_eq!(identity.byte_order, None);
        assert_eq!(identity.confidence, Confidence::Certain);
        assert_eq!(canonical_sha256(&path).unwrap().unwrap(), sha256(&rom));
    }

    #[test]
    fn nds_extracts_header_and_hashes_raw() {
        let dir = tempdir();
        let mut rom = vec![0u8; 0x200];
        rom[0x00..0x0C].copy_from_slice(b"TEST QUEST\0\0");
        rom[0x0C..0x10].copy_from_slice(b"ADAE");
        rom[0x1E] = 1;
        let path = write(&dir, "quest.nds", &rom);

        let identity = identify(&path).unwrap().expect("nds");
        assert_eq!(identity.platform.id, "nds");
        assert_eq!(identity.game_code.as_deref(), Some("ADAE"));
        assert_eq!(identity.title.as_deref(), Some("TEST QUEST"));
        assert_eq!(identity.region.as_deref(), Some("USA"));
        assert_eq!(identity.revision, Some(1));
        assert_eq!(identity.byte_order, None);
        assert_eq!(identity.confidence, Confidence::Certain);
        assert_eq!(canonical_sha256(&path).unwrap().unwrap(), sha256(&rom));
    }

    #[test]
    fn gamecube_requires_disc_magic() {
        let dir = tempdir();
        let mut rom = vec![0u8; 0x600];
        rom[0..6].copy_from_slice(b"GALE01");
        rom[7] = 2;
        rom[0x1C..0x20].copy_from_slice(GAMECUBE_MAGIC);
        rom[0x20..0x2A].copy_from_slice(b"TEST DISC\0");
        let path = write(&dir, "game.iso", &rom);

        let identity = identify(&path).unwrap().expect("gamecube");
        assert_eq!(identity.platform.id, "gamecube");
        assert_eq!(identity.game_code.as_deref(), Some("GALE01"));
        assert_eq!(identity.title.as_deref(), Some("TEST DISC"));
        assert_eq!(identity.region.as_deref(), Some("USA"));
        assert_eq!(identity.revision, Some(2));
        assert_eq!(identity.confidence, Confidence::Certain);
        assert_eq!(canonical_sha256(&path).unwrap(), Some(sha256(&rom)));

        // A .iso without the disc magic may be a PlayStation disc.
        let mut other = rom.clone();
        other[0x1C..0x20].fill(0);
        let other_path = write(&dir, "other.iso", &other);
        assert!(identify(&other_path).unwrap().is_none());
        assert!(canonical_sha256(&other_path).unwrap().is_none());
    }

    #[test]
    fn snes_identifies_title_and_strips_copier_header() {
        let dir = tempdir();
        let mut body = vec![0u8; 0x8000];
        body[0x7FC0..0x7FC0 + 12].copy_from_slice(b"TRIGGER TEST");
        let plain = write(&dir, "game.sfc", &body);

        let identity = identify(&plain).unwrap().expect("snes");
        assert_eq!(identity.platform.id, "snes");
        assert_eq!(identity.title.as_deref(), Some("TRIGGER TEST"));
        assert_eq!(identity.confidence, Confidence::Likely);
        assert_eq!(canonical_sha256(&plain).unwrap().unwrap(), sha256(&body));

        let mut with_copier = vec![0u8; SNES_COPIER_BYTES as usize];
        with_copier.extend_from_slice(&body);
        let smc = write(&dir, "game.smc", &with_copier);
        assert_eq!(
            identify(&smc).unwrap().expect("snes").title.as_deref(),
            Some("TRIGGER TEST")
        );
        assert_eq!(
            canonical_sha256(&smc).unwrap().unwrap(),
            sha256(&body),
            "the 512-byte copier header is stripped"
        );
        assert_ne!(sha256(&with_copier), sha256(&body));
    }

    #[test]
    fn snes_reads_a_hirom_header() {
        let dir = tempdir();
        let mut body = vec![0u8; 0x10000];
        body[0xFFC0..0xFFC0 + 11].copy_from_slice(b"HIROM TEST\0");
        let path = write(&dir, "hirom.sfc", &body);
        let identity = identify(&path).unwrap().expect("hirom");
        assert_eq!(identity.title.as_deref(), Some("HIROM TEST"));
        assert_eq!(canonical_sha256(&path).unwrap().unwrap(), sha256(&body));
    }

    #[test]
    fn truncated_headers_are_rejected() {
        let dir = tempdir();
        let n64 = write(&dir, "short.z64", &[0x80, 0x37, 0x12, 0x40, 0, 0, 0, 0]);
        assert!(identify(&n64).unwrap().is_none());
        let gba = write(&dir, "short.gba", &[0u8; 0x40]);
        assert!(identify(&gba).unwrap().is_none());
        let nds = write(&dir, "short.nds", &[0u8; 0x10]);
        assert!(identify(&nds).unwrap().is_none());
        let iso = write(&dir, "short.iso", &[0u8; 0x10]);
        assert!(identify(&iso).unwrap().is_none());
        let sfc = write(&dir, "short.sfc", &[0u8; 0x1000]);
        assert!(identify(&sfc).unwrap().is_none());
    }

    #[test]
    fn non_rom_files_return_none() {
        let dir = tempdir();
        let body = n64_body(0x2000);

        // A supported header under an unsupported extension is ignored.
        let text = write(&dir, "notes.txt", &body);
        assert!(identify(&text).unwrap().is_none());
        assert!(canonical_sha256(&text).unwrap().is_none());
        let masked = write(&dir, "game.bin", &body);
        assert!(identify(&masked).unwrap().is_none());
        assert!(canonical_sha256(&masked).unwrap().is_none());

        // A supported extension with no plausible header is ignored.
        let zeros_gba = write(&dir, "zeros.gba", &[0u8; 0x200]);
        assert!(identify(&zeros_gba).unwrap().is_none());
        let zeros_iso = write(&dir, "zeros.iso", &[0u8; 0x200]);
        assert!(identify(&zeros_iso).unwrap().is_none());
        assert!(canonical_sha256(&zeros_iso).unwrap().is_none());
    }

    #[test]
    fn forged_n64_header_without_magic_is_a_guess() {
        let dir = tempdir();
        let path = write(&dir, "forged.n64", &[0x41; 0x40]);
        let identity = identify(&path).unwrap().expect("weak guess");
        assert_eq!(identity.platform.id, "n64");
        assert_eq!(identity.confidence, Confidence::Guess);
        assert_eq!(identity.byte_order, Some(ByteOrder::WordSwapped));
    }
}
