//! `.nup` (NUP — NX Package Format) identification.
//!
//! A `.nup` is a single-file container of already-decrypted Switch 1/2 trees
//! (ExeFS + RomFS; base, update and add-on packages). Ludex reads it only to
//! answer "which game, which build is this?", so a dropped dump can be matched
//! to a recomp project. Nothing is unpacked: [`identify`] reads the
//! superblock, the table of contents, the `exefs` directory of one package and
//! the first 96 bytes (`0x60`) of its `main` file.
//!
//! The layout below is the published format 1 specification
//! (`github.com/a55uka/nup`, MIT). It is implemented from that document, not
//! from the GPL-3.0 recomp launchers that also read this format. Every read is
//! bounds-checked against the real file length, no allocation is taken from an
//! unchecked size field, and anything malformed, truncated or written by a
//! newer format major yields `Ok(None)` — never a panic.
//!
//! # Layout (all integers little-endian)
//!
//! ```text
//! superblock, offset 0x00, 0x80 bytes
//!   0x00  4  magic "NUP" + format major (1)
//!   0x04  2  header_size (>= 0x80)
//!   0x06  2  header_version (1)
//!   0x08  8  toc_offset (== header_size)
//!   0x10  8  toc_size
//!   0x18 32  toc_sha256
//!   0x38  8  blob_offset (16-byte aligned, >= toc_offset + toc_size)
//!   0x40  8  file_size (must equal the real length)
//!   0x48  4  package_count
//!   0x4C  4  flags (0 in format 1)
//!   0x50 16  uuid
//!   0x60 32  reserved
//!
//! TOC, at toc_offset; every offset inside it is relative to the TOC start
//!   0x00  4  magic "TOC" + 1
//!   0x04  4  package_count (cross-checked with the superblock)
//!   0x08  8  dir_count
//!   0x10  8  file_count
//!   0x18  8  string_pool_off
//!   0x20  8  string_pool_size
//!   0x28  8  reserved
//!   0x30 40  package records, 0x40 each
//!        ... directory records, 0x18 each
//!        ... file records, 0x50 each
//!        ... children array, u32 node ids
//!        ... string pool, UTF-8, referenced by (offset, length)
//! ```
//!
//! Package record: `title_id u64, root_dir u32, exefs_dir u32, romfs_dir u32,
//! version u32, kind u8, flags u8, …`; kind `0` base, `1` update, `2` add-on
//! (DLC), `3` add-on update and `4` system are reserved; `5..` is unknown.
//! `0xFFFFFFFF` marks an absent `exefs_dir` / `romfs_dir`.
//!
//! Directory record: `name_off u32, name_len u32, first_child u32,
//! child_count u32, reserved u64`. File record: `name_off u32, name_len u32,
//! size u64, extent_offset u64, extent_size u64, sha256 [u8; 32], codec u8,
//! …`. A child node id below `dir_count` is a directory, otherwise it indexes
//! the file table after subtracting `dir_count`.
//!
//! # What is returned
//!
//! [`NupIdentity::titles`] lists every package in TOC order. Its `version` is
//! the raw `u32` from the record, widened to `u64` and **never decoded**: one
//! shipping title stores `655360` (`0xA0000`) for its 2.0.1 update, which a
//! major/minor/micro split would report as 10.0.0.
//!
//! [`NupIdentity::build_id`] is the 32-byte NSO module id of `exefs/main`
//! (header bytes `0x40..0x60`), lowercase hex. Recomp catalogs match a prefix
//! of it — 8 hex digits for one project, 20 bytes for another — so the full
//! value is returned and the catalog decides. When a container carries both a
//! base and an update, the update is chosen even if its version is lower;
//! add-on packages are listed but never chosen.
//!
//! The optional package meta block (spec §5) is ignored, including its
//! build-id TLV: the build id here always comes from `exefs/main`, as a
//! container carries no guarantee that the TLV exists or is honest.

use std::fs::File;
use std::io::{self, ErrorKind, Read, Seek, SeekFrom};
use std::path::Path;

use sha2::{Digest, Sha256};

/// Size of a format 1 superblock.
const SUPERBLOCK_BYTES: u64 = 0x80;

/// Format major accepted by this reader, read from the fourth magic byte.
const FORMAT_MAJOR: u8 = 1;

/// Fixed sizes of the TOC header and of each table record.
const TOC_HEADER_BYTES: u64 = 0x30;
const PACKAGE_RECORD_BYTES: u64 = 0x40;
const DIR_RECORD_BYTES: u64 = 0x18;
const FILE_RECORD_BYTES: u64 = 0x50;

/// `exefs_dir` / `romfs_dir` sentinel for an absent tree.
const NO_DIR: u32 = u32::MAX;

/// Name of the main NSO inside the ExeFS directory.
const MAIN_NAME: &str = "main";

/// Largest TOC loaded into memory. A real container's TOC is a few hundred
/// kilobytes; the cap keeps a forged `toc_size` from driving an allocation.
const MAX_TOC_BYTES: u64 = 64 * 1024 * 1024;
/// Package records accepted per container.
const MAX_PACKAGES: u32 = 64;
/// Directory and file records accepted per container, before the record
/// tables are checked against `toc_size`.
const MAX_DIRS: u64 = 1 << 20;
const MAX_FILES: u64 = 1 << 21;
/// Children accepted for the one directory that is walked.
const MAX_DIR_CHILDREN: u32 = 4096;

/// Bytes of the NSO header that must be readable to reach the module id.
const NSO_HEADER_BYTES: u64 = 0x60;
/// Range of the NSO header holding the module build id.
const BUILD_ID_START: usize = 0x40;
const BUILD_ID_END: usize = 0x60;

/// Magic of an uncompressed (or segment-compressed) NSO module.
const NSO_MAGIC: &[u8; 4] = b"NSO0";
/// Zstandard frame magic, used to recognise whole-file compression.
const ZSTD_MAGIC: &[u8; 4] = &[0x28, 0xB5, 0x2F, 0xFD];

/// One package (title) of a `.nup`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NupTitle {
    /// Package kind: `0` base, `1` update, `2` add-on (DLC), `3` add-on
    /// update (reserved), `4` system (reserved).
    pub kind: u8,
    /// 64-bit title id, uppercase hex, zero-padded to 16 digits.
    pub id_hex: String,
    /// Raw `u32` version from the package record, widened. Opaque: do not
    /// split it into major/minor/micro (see the module documentation).
    pub version: u64,
}

/// What [`identify`] can read from a `.nup` without unpacking it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NupIdentity {
    /// Format major from the fourth magic byte. Always `1` today: any other
    /// value is rejected as unknown.
    pub format_major: u8,
    /// Every package, in table-of-contents order.
    pub titles: Vec<NupTitle>,
    /// NSO module id of the chosen `exefs/main`, 64 lowercase hex digits, or
    /// `None` when no base/update package carries an ExeFS `main`.
    pub build_id: Option<String>,
}

/// Identifies a `.nup` from its header, without unpacking the container.
///
/// The file is opened and read regardless of its extension — the content is
/// the authority, and a `.nup` renamed to something else is still recognised.
/// Only the superblock, the table of contents, one directory record, one file
/// record and 96 bytes of the `exefs/main` NSO header are read.
///
/// Returns `Ok(None)` for anything that is not a format 1 container: wrong
/// magic, unknown format major, truncated copy, failing record bounds, an
/// oversized table, or a TOC checksum mismatch.
///
/// # Errors
///
/// Returns the I/O error when the file cannot be opened or read.
pub fn identify(path: &Path) -> io::Result<Option<NupIdentity>> {
    let mut file = File::open(path)?;
    let file_len = file.metadata()?.len();
    let Some(superblock_bytes) = read_range(&mut file, file_len, 0, SUPERBLOCK_BYTES)? else {
        return Ok(None);
    };
    let Some(superblock) = Superblock::parse(&superblock_bytes, file_len) else {
        return Ok(None);
    };
    let Some(toc_bytes) = read_range(
        &mut file,
        file_len,
        superblock.toc_offset,
        superblock.toc_size,
    )?
    else {
        return Ok(None);
    };
    // Spec §2 rule 4: verify the TOC digest before trusting any value taken
    // from it. Without this, a single flipped byte silently renames a game.
    if Sha256::digest(&toc_bytes)[..] != superblock.toc_sha256[..] {
        return Ok(None);
    }
    let Some(toc) = Toc::parse(&toc_bytes, superblock.package_count) else {
        return Ok(None);
    };
    let build_id = match &toc.main {
        None => None,
        Some(entry) if entry.codec > 1 => return Ok(None),
        Some(entry) => read_build_id(&mut file, file_len, superblock.blob_offset, entry)?,
    };
    let titles = toc
        .packages
        .iter()
        .map(|package| NupTitle {
            kind: package.kind,
            id_hex: format!("{:016X}", package.title_id),
            version: u64::from(package.version),
        })
        .collect();
    Ok(Some(NupIdentity {
        format_major: superblock.format_major,
        titles,
        build_id,
    }))
}

/// Validated superblock fields this reader uses.
struct Superblock {
    format_major: u8,
    toc_offset: u64,
    toc_size: u64,
    toc_sha256: [u8; 32],
    blob_offset: u64,
    package_count: u32,
}

impl Superblock {
    /// Parses and validates the 0x80-byte superblock against the real file
    /// length. `None` means "not a format 1 container" or "truncated".
    fn parse(bytes: &[u8], file_len: u64) -> Option<Self> {
        if bytes.len() < SUPERBLOCK_BYTES as usize {
            return None;
        }
        if !bytes.starts_with(b"NUP") {
            return None;
        }
        let format_major = *bytes.get(3)?;
        if format_major != FORMAT_MAJOR {
            return None;
        }
        let header_size = u64::from(le_u16(bytes, 0x04)?);
        let header_version = le_u16(bytes, 0x06)?;
        // Format 1 fields live in the first 0x80 bytes; a later header
        // revision may append fields after them, which are ignored.
        if header_size < SUPERBLOCK_BYTES || header_version == 0 {
            return None;
        }
        let toc_offset = le_u64(bytes, 0x08)?;
        if toc_offset != header_size {
            return None;
        }
        let toc_size = le_u64(bytes, 0x10)?;
        if toc_size == 0 || toc_size > MAX_TOC_BYTES {
            return None;
        }
        let mut toc_sha256 = [0u8; 32];
        toc_sha256.copy_from_slice(bytes.get(0x18..0x38)?);
        let blob_offset = le_u64(bytes, 0x38)?;
        let file_size = le_u64(bytes, 0x40)?;
        let package_count = le_u32(bytes, 0x48)?;
        let flags = le_u32(bytes, 0x4C)?;
        if !(1..=MAX_PACKAGES).contains(&package_count) {
            return None;
        }
        if flags != 0 {
            return None;
        }
        if file_size != file_len || blob_offset > file_len {
            return None;
        }
        if !blob_offset.is_multiple_of(16) || blob_offset < toc_offset.checked_add(toc_size)? {
            return None;
        }
        Some(Self {
            format_major,
            toc_offset,
            toc_size,
            toc_sha256,
            blob_offset,
            package_count,
        })
    }
}

/// A package record, reduced to what identification needs.
struct PackageRecord {
    title_id: u64,
    exefs_dir: u32,
    version: u32,
    kind: u8,
}

/// A file record, reduced to what identification needs.
struct FileEntry {
    size: u64,
    extent_offset: u64,
    extent_size: u64,
    codec: u8,
}

/// Outcome of walking one directory for `main`.
enum MainFile {
    Missing,
    Found(FileEntry),
}

/// Parsed table of contents.
struct Toc {
    packages: Vec<PackageRecord>,
    main: Option<FileEntry>,
}

impl Toc {
    /// Parses the record tables and resolves the chosen package's `main`.
    /// `None` means the TOC is malformed.
    fn parse(bytes: &[u8], package_count: u32) -> Option<Self> {
        if !bytes.starts_with(b"TOC\x01") {
            return None;
        }
        if le_u32(bytes, 0x04)? != package_count {
            return None;
        }
        let dir_count = le_u64(bytes, 0x08)?;
        let file_count = le_u64(bytes, 0x10)?;
        let pool_offset = le_u64(bytes, 0x18)?;
        let pool_size = le_u64(bytes, 0x20)?;
        if dir_count > MAX_DIRS || file_count > MAX_FILES {
            return None;
        }
        let dir_count = u32::try_from(dir_count).ok()?;
        let file_count = u32::try_from(file_count).ok()?;

        // Record tables are contiguous from 0x30, then the children array,
        // then the pool. Compute the layout before touching any record.
        let packages_at = TOC_HEADER_BYTES;
        let dirs_at =
            packages_at.checked_add(u64::from(package_count).checked_mul(PACKAGE_RECORD_BYTES)?)?;
        let files_at = dirs_at.checked_add(u64::from(dir_count).checked_mul(DIR_RECORD_BYTES)?)?;
        let children_at =
            files_at.checked_add(u64::from(file_count).checked_mul(FILE_RECORD_BYTES)?)?;
        let toc_len = u64::try_from(bytes.len()).ok()?;
        if children_at > toc_len || pool_offset < children_at {
            return None;
        }
        let pool_end = pool_offset.checked_add(pool_size)?;
        if pool_end > toc_len {
            return None;
        }
        let children_bytes = pool_offset - children_at;
        if children_bytes % 4 != 0 {
            return None;
        }
        let child_slots = children_bytes / 4;

        let pool_start = usize::try_from(pool_offset).ok()?;
        let pool_len = usize::try_from(pool_size).ok()?;
        let pool = bytes.get(pool_start..pool_start.checked_add(pool_len)?)?;

        let packages_at = usize::try_from(packages_at).ok()?;
        let packages = parse_packages(bytes, packages_at, package_count, dir_count)?;
        let tables = Tables {
            bytes,
            dirs_at: usize::try_from(dirs_at).ok()?,
            files_at: usize::try_from(files_at).ok()?,
            children_at: usize::try_from(children_at).ok()?,
            child_slots,
            dir_count,
            file_count,
            pool,
        };
        let main = match pick_main(&packages) {
            Some(dir_id) => match tables.main_file(dir_id)? {
                MainFile::Missing => None,
                MainFile::Found(entry) => Some(entry),
            },
            None => None,
        };
        Some(Self { packages, main })
    }
}

/// Read-only view of the TOC tables, used to walk one directory.
struct Tables<'a> {
    bytes: &'a [u8],
    dirs_at: usize,
    files_at: usize,
    children_at: usize,
    child_slots: u64,
    dir_count: u32,
    file_count: u32,
    pool: &'a [u8],
}

impl Tables<'_> {
    /// Returns `exefs/main` of the directory `dir_id`, if the tree is sound.
    /// `None` means a record points outside its table.
    fn main_file(&self, dir_id: u32) -> Option<MainFile> {
        let dir_at = self.dirs_at.checked_add(
            usize::try_from(dir_id)
                .ok()?
                .checked_mul(DIR_RECORD_BYTES as usize)?,
        )?;
        let first_child = le_u32(self.bytes, dir_at.checked_add(0x08)?)?;
        let child_count = le_u32(self.bytes, dir_at.checked_add(0x0C)?)?;
        if child_count > MAX_DIR_CHILDREN {
            return None;
        }
        let first = u64::from(first_child);
        let count = u64::from(child_count);
        if first.checked_add(count)? > self.child_slots {
            return None;
        }
        for slot in 0..count {
            let slot_index = usize::try_from(first.checked_add(slot)?).ok()?;
            let at = self.children_at.checked_add(slot_index.checked_mul(4)?)?;
            let node = le_u32(self.bytes, at)?;
            if node < self.dir_count {
                // Subdirectories are not scanned: `exefs/main` is a direct
                // child of the ExeFS directory in every known dump.
                continue;
            }
            let file_id = node - self.dir_count;
            if file_id >= self.file_count {
                return None;
            }
            let file_at = self.files_at.checked_add(
                usize::try_from(file_id)
                    .ok()?
                    .checked_mul(FILE_RECORD_BYTES as usize)?,
            )?;
            let name_offset = le_u32(self.bytes, file_at)?;
            let name_len = le_u32(self.bytes, file_at.checked_add(0x04)?)?;
            if self.name(name_offset, name_len)? != MAIN_NAME {
                continue;
            }
            return Some(MainFile::Found(FileEntry {
                size: le_u64(self.bytes, file_at.checked_add(0x08)?)?,
                extent_offset: le_u64(self.bytes, file_at.checked_add(0x10)?)?,
                extent_size: le_u64(self.bytes, file_at.checked_add(0x18)?)?,
                codec: *self.bytes.get(file_at.checked_add(0x40)?)?,
            }));
        }
        Some(MainFile::Missing)
    }

    /// Reads a `(offset, length)` string out of the pool.
    fn name(&self, offset: u32, len: u32) -> Option<&str> {
        let start = usize::try_from(offset).ok()?;
        let end = start.checked_add(usize::try_from(len).ok()?)?;
        core::str::from_utf8(self.pool.get(start..end)?).ok()
    }
}

/// Parses every package record, rejecting unknown kinds and record flags.
fn parse_packages(
    bytes: &[u8],
    table_at: usize,
    count: u32,
    dir_count: u32,
) -> Option<Vec<PackageRecord>> {
    let mut packages = Vec::with_capacity(count as usize);
    for index in 0..count as usize {
        let at = table_at.checked_add(index.checked_mul(PACKAGE_RECORD_BYTES as usize)?)?;
        let title_id = le_u64(bytes, at)?;
        let root_dir = le_u32(bytes, at.checked_add(0x08)?)?;
        let exefs_dir = le_u32(bytes, at.checked_add(0x0C)?)?;
        let romfs_dir = le_u32(bytes, at.checked_add(0x10)?)?;
        let version = le_u32(bytes, at.checked_add(0x14)?)?;
        let kind = *bytes.get(at.checked_add(0x18)?)?;
        let flags = *bytes.get(at.checked_add(0x19)?)?;
        if kind >= 5 || flags & !0x01 != 0 {
            return None;
        }
        if root_dir >= dir_count {
            return None;
        }
        if exefs_dir != NO_DIR && exefs_dir >= dir_count {
            return None;
        }
        if romfs_dir != NO_DIR && romfs_dir >= dir_count {
            return None;
        }
        packages.push(PackageRecord {
            title_id,
            exefs_dir,
            version,
            kind,
        });
    }
    Some(packages)
}

/// Picks the ExeFS to read. Base and update share one title id; the update is
/// preferred over the base regardless of version, and add-ons are never
/// candidates even when their version is higher.
fn pick_main(packages: &[PackageRecord]) -> Option<u32> {
    let mut best: Option<(bool, u64, u32)> = None;
    for package in packages {
        if package.kind > 1 || package.exefs_dir == NO_DIR {
            continue;
        }
        let rank = (package.kind == 1, u64::from(package.version));
        let replace = match best {
            Some((update, version, _)) => rank > (update, version),
            None => true,
        };
        if replace {
            best = Some((rank.0, rank.1, package.exefs_dir));
        }
    }
    best.map(|(_, _, exefs_dir)| exefs_dir)
}

/// Reads the module build id out of `exefs/main`.
///
/// Returns `Ok(None)` when the extent is outside the blob, when `main` is not
/// an NSO, or when a compressed frame cannot be decoded. The identity is
/// still returned in that case: the titles come from the hash-checked TOC and
/// stay trustworthy.
fn read_build_id(
    file: &mut File,
    file_len: u64,
    blob_offset: u64,
    entry: &FileEntry,
) -> io::Result<Option<String>> {
    if entry.size < NSO_HEADER_BYTES || entry.extent_size == 0 {
        return Ok(None);
    }
    let Some(extent_end) = entry.extent_offset.checked_add(entry.extent_size) else {
        return Ok(None);
    };
    if entry.extent_offset < blob_offset
        || !entry.extent_offset.is_multiple_of(16)
        || extent_end > file_len
    {
        return Ok(None);
    }
    let header = match entry.codec {
        0 => {
            if entry.extent_size < NSO_HEADER_BYTES {
                return Ok(None);
            }
            let Some(bytes) = read_range(file, file_len, entry.extent_offset, NSO_HEADER_BYTES)?
            else {
                return Ok(None);
            };
            if bytes.starts_with(NSO_MAGIC) {
                Some(bytes)
            } else if bytes.starts_with(ZSTD_MAGIC) {
                // Some older packers wrote a zstd frame while leaving
                // `codec` at raw; the spec does not bless it, real files do.
                zstd_header(file, entry.extent_offset, entry.extent_size)?
            } else {
                None
            }
        }
        1 => zstd_header(file, entry.extent_offset, entry.extent_size)?,
        _ => None,
    };
    let Some(header) = header else {
        return Ok(None);
    };
    if !header.starts_with(NSO_MAGIC) {
        return Ok(None);
    }
    Ok(Some(hex::encode(&header[BUILD_ID_START..BUILD_ID_END])))
}

/// Decompresses at most the first NSO header from a zstd extent.
fn zstd_header(file: &mut File, offset: u64, extent_size: u64) -> io::Result<Option<Vec<u8>>> {
    file.seek(SeekFrom::Start(offset))?;
    let Ok(mut decoder) = zstd::stream::read::Decoder::new(file.by_ref().take(extent_size)) else {
        return Ok(None);
    };
    let mut header = vec![0u8; NSO_HEADER_BYTES as usize];
    match decoder.read_exact(&mut header) {
        Ok(()) => Ok(Some(header)),
        // A truncated or corrupt frame is not a reason to fail the whole
        // identification: it only means the build id cannot be trusted.
        Err(_) => Ok(None),
    }
}

/// Reads `len` bytes at `offset`, refusing ranges outside the file before
/// allocating. A concurrent shrink is reported as `Ok(None)`.
fn read_range(
    file: &mut File,
    file_len: u64,
    offset: u64,
    len: u64,
) -> io::Result<Option<Vec<u8>>> {
    let Some(end) = offset.checked_add(len) else {
        return Ok(None);
    };
    if end > file_len {
        return Ok(None);
    }
    let Ok(len) = usize::try_from(len) else {
        return Ok(None);
    };
    let mut buffer = vec![0u8; len];
    file.seek(SeekFrom::Start(offset))?;
    match file.read_exact(&mut buffer) {
        Ok(()) => Ok(Some(buffer)),
        Err(error) if error.kind() == ErrorKind::UnexpectedEof => Ok(None),
        Err(error) => Err(error),
    }
}

/// Little-endian `u16` at `offset`, `None` when the slice is too short.
fn le_u16(bytes: &[u8], offset: usize) -> Option<u16> {
    let end = offset.checked_add(2)?;
    Some(u16::from_le_bytes(bytes.get(offset..end)?.try_into().ok()?))
}

/// Little-endian `u32` at `offset`, `None` when the slice is too short.
fn le_u32(bytes: &[u8], offset: usize) -> Option<u32> {
    let end = offset.checked_add(4)?;
    Some(u32::from_le_bytes(bytes.get(offset..end)?.try_into().ok()?))
}

/// Little-endian `u64` at `offset`, `None` when the slice is too short.
fn le_u64(bytes: &[u8], offset: usize) -> Option<u64> {
    let end = offset.checked_add(8)?;
    Some(u64::from_le_bytes(bytes.get(offset..end)?.try_into().ok()?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;
    use tempfile::TempDir;

    const BASE_TITLE: u64 = 0x0100_0000_0000_0000;
    const DLC_TITLE: u64 = 0x0100_0000_0000_1000;

    /// One synthetic package: a root directory holding `exefs`, which holds
    /// one `main` NSO carrying `build_id`.
    struct PkgSpec {
        title_id: u64,
        kind: u8,
        version: u32,
        build_id: [u8; 32],
        codec: u8,
    }

    fn pkg(title_id: u64, kind: u8, version: u32, seed: u8, codec: u8) -> PkgSpec {
        PkgSpec {
            title_id,
            kind,
            version,
            build_id: [seed; 32],
            codec,
        }
    }

    fn write_fixture(dir: &TempDir, name: &str, bytes: &[u8]) -> PathBuf {
        let path = dir.path().join(name);
        fs::write(&path, bytes).expect("write fixture");
        path
    }

    fn put_u16(bytes: &mut [u8], at: usize, value: u16) {
        bytes[at..at + 2].copy_from_slice(&value.to_le_bytes());
    }

    fn put_u32(bytes: &mut [u8], at: usize, value: u32) {
        bytes[at..at + 4].copy_from_slice(&value.to_le_bytes());
    }

    fn put_u64(bytes: &mut [u8], at: usize, value: u64) {
        bytes[at..at + 8].copy_from_slice(&value.to_le_bytes());
    }

    fn align16(value: u64) -> u64 {
        (value + 15) & !15
    }

    fn push_name(pool: &mut Vec<u8>, name: &str) -> (u32, u32) {
        let offset = pool.len() as u32;
        pool.extend_from_slice(name.as_bytes());
        (offset, name.len() as u32)
    }

    /// Builds a spec-conforming container: one tree per package
    /// (`root/exefs/main`), records in the canonical order, correct TOC hash.
    fn container(packages: &[PkgSpec]) -> Vec<u8> {
        const SUPERBLOCK: usize = 0x80;

        let package_count = packages.len() as u64;
        let dir_count = package_count * 2;
        let file_count = package_count;

        let payloads: Vec<(Vec<u8>, Vec<u8>)> = packages
            .iter()
            .map(|package| {
                let mut nso = vec![0u8; 0x100];
                nso[..4].copy_from_slice(b"NSO0");
                nso[0x40..0x60].copy_from_slice(&package.build_id);
                let stored = match package.codec {
                    0 => nso.clone(),
                    1 => zstd::stream::encode_all(&nso[..], 3).expect("zstd encode"),
                    other => panic!("unsupported test codec {other}"),
                };
                (nso, stored)
            })
            .collect();

        let mut pool = Vec::new();
        let mut root_names = Vec::new();
        let mut exefs_names = Vec::new();
        let mut main_names = Vec::new();
        for _ in packages {
            root_names.push(push_name(&mut pool, "root"));
            exefs_names.push(push_name(&mut pool, "exefs"));
            main_names.push(push_name(&mut pool, MAIN_NAME));
        }

        let packages_at = 0x30u64;
        let dirs_at = packages_at + package_count * PACKAGE_RECORD_BYTES;
        let files_at = dirs_at + dir_count * DIR_RECORD_BYTES;
        let children_at = files_at + file_count * FILE_RECORD_BYTES;
        // One child slot per directory: root -> exefs, exefs -> main.
        let child_slots = dir_count;
        let pool_at = children_at + child_slots * 4;
        let toc_size = pool_at + pool.len() as u64;

        let blob_at = align16(SUPERBLOCK as u64 + toc_size);
        let mut cursor = blob_at;
        let mut extents = Vec::new();
        for (_, stored) in &payloads {
            cursor = align16(cursor);
            extents.push(cursor);
            cursor += stored.len() as u64;
        }
        let file_size = cursor;

        let mut toc = vec![0u8; toc_size as usize];
        toc[..4].copy_from_slice(b"TOC\x01");
        put_u32(&mut toc, 0x04, packages.len() as u32);
        put_u64(&mut toc, 0x08, dir_count);
        put_u64(&mut toc, 0x10, file_count);
        put_u64(&mut toc, 0x18, pool_at);
        put_u64(&mut toc, 0x20, pool.len() as u64);

        for (index, package) in packages.iter().enumerate() {
            let at = (packages_at + index as u64 * PACKAGE_RECORD_BYTES) as usize;
            put_u64(&mut toc, at, package.title_id);
            put_u32(&mut toc, at + 0x08, (index * 2) as u32);
            put_u32(&mut toc, at + 0x0C, (index * 2 + 1) as u32);
            put_u32(&mut toc, at + 0x10, NO_DIR);
            put_u32(&mut toc, at + 0x14, package.version);
            toc[at + 0x18] = package.kind;
        }

        let mut next_child = 0usize;
        for index in 0..packages.len() {
            let root_at = (dirs_at + (index as u64 * 2) * DIR_RECORD_BYTES) as usize;
            put_u32(&mut toc, root_at, root_names[index].0);
            put_u32(&mut toc, root_at + 0x04, root_names[index].1);
            put_u32(&mut toc, root_at + 0x08, next_child as u32);
            put_u32(&mut toc, root_at + 0x0C, 1);
            put_u32(
                &mut toc,
                children_at as usize + next_child * 4,
                (index * 2 + 1) as u32,
            );
            next_child += 1;

            let exefs_at = (dirs_at + (index as u64 * 2 + 1) * DIR_RECORD_BYTES) as usize;
            put_u32(&mut toc, exefs_at, exefs_names[index].0);
            put_u32(&mut toc, exefs_at + 0x04, exefs_names[index].1);
            put_u32(&mut toc, exefs_at + 0x08, next_child as u32);
            put_u32(&mut toc, exefs_at + 0x0C, 1);
            put_u32(
                &mut toc,
                children_at as usize + next_child * 4,
                dir_count as u32 + index as u32,
            );
            next_child += 1;
        }

        for index in 0..packages.len() {
            let at = (files_at + index as u64 * FILE_RECORD_BYTES) as usize;
            put_u32(&mut toc, at, main_names[index].0);
            put_u32(&mut toc, at + 0x04, main_names[index].1);
            put_u64(&mut toc, at + 0x08, payloads[index].0.len() as u64);
            put_u64(&mut toc, at + 0x10, extents[index]);
            put_u64(&mut toc, at + 0x18, payloads[index].1.len() as u64);
            toc[at + 0x20..at + 0x40].copy_from_slice(&Sha256::digest(&payloads[index].0));
            toc[at + 0x40] = packages[index].codec;
        }
        toc[pool_at as usize..].copy_from_slice(&pool);

        let mut out = vec![0u8; blob_at as usize];
        out[SUPERBLOCK..SUPERBLOCK + toc.len()].copy_from_slice(&toc);
        for (index, (_, stored)) in payloads.iter().enumerate() {
            out.resize(extents[index] as usize, 0);
            out.extend_from_slice(stored);
        }

        out[..4].copy_from_slice(b"NUP\x01");
        put_u16(&mut out, 0x04, 0x80);
        put_u16(&mut out, 0x06, 1);
        put_u64(&mut out, 0x08, 0x80);
        put_u64(&mut out, 0x10, toc_size);
        out[0x18..0x38].copy_from_slice(&Sha256::digest(&toc));
        put_u64(&mut out, 0x38, blob_at);
        put_u64(&mut out, 0x40, file_size);
        put_u32(&mut out, 0x48, packages.len() as u32);
        out
    }

    /// Patches a TOC field and recomputes the superblock digest, so the
    /// mutated container still passes the integrity gate.
    fn patch_toc(bytes: &mut [u8], at: usize, value: &[u8]) {
        let toc_offset = 0x80usize;
        bytes[toc_offset + at..toc_offset + at + value.len()].copy_from_slice(value);
        let toc_size = u64::from_le_bytes(bytes[0x10..0x18].try_into().expect("toc size")) as usize;
        let digest = Sha256::digest(&bytes[toc_offset..toc_offset + toc_size]);
        bytes[0x18..0x38].copy_from_slice(&digest);
    }

    #[test]
    fn base_only_container_is_identified() {
        let dir = tempfile::tempdir().expect("tempdir");
        // 655360 is the real raw value of a 2.0.1 update: it must come back
        // as-is, never as 10.0.0.
        let bytes = container(&[pkg(BASE_TITLE, 0, 655_360, 0xAA, 0)]);
        let path = write_fixture(&dir, "base.nup", &bytes);

        let identity = identify(&path).expect("identify").expect("recognised");

        assert_eq!(identity.format_major, 1);
        assert_eq!(identity.titles.len(), 1);
        assert_eq!(identity.titles[0].kind, 0);
        assert_eq!(identity.titles[0].id_hex, "0100000000000000");
        assert_eq!(identity.titles[0].version, 655_360);
        assert_eq!(
            identity.build_id.as_deref(),
            Some(hex::encode([0xAAu8; 32]).as_str())
        );
    }

    #[test]
    fn update_outranks_base_even_with_a_lower_version() {
        let dir = tempfile::tempdir().expect("tempdir");
        let bytes = container(&[
            pkg(BASE_TITLE, 0, 0x7_0000, 0xAA, 0),
            pkg(BASE_TITLE, 1, 0x1_0000, 0xBB, 0),
        ]);
        let path = write_fixture(&dir, "merged.nup", &bytes);

        let identity = identify(&path).expect("identify").expect("recognised");

        assert_eq!(identity.titles.len(), 2);
        assert_eq!(identity.titles[0].version, 0x7_0000);
        assert_eq!(identity.titles[1].version, 0x1_0000);
        assert_eq!(
            identity.build_id.as_deref(),
            Some(hex::encode([0xBBu8; 32]).as_str()),
            "the update's main must win over the higher-versioned base"
        );
    }

    #[test]
    fn addon_is_listed_but_never_chosen() {
        let dir = tempfile::tempdir().expect("tempdir");
        let bytes = container(&[
            pkg(BASE_TITLE, 0, 0x1_0000, 0xAA, 0),
            pkg(BASE_TITLE, 1, 0x2_0000, 0xBB, 0),
            pkg(DLC_TITLE, 2, u32::MAX, 0xCC, 0),
        ]);
        let path = write_fixture(&dir, "dlc.nup", &bytes);

        let identity = identify(&path).expect("identify").expect("recognised");

        assert_eq!(identity.titles.len(), 3);
        assert_eq!(identity.titles[2].kind, 2);
        assert_eq!(identity.titles[2].id_hex, "0100000000001000");
        assert_eq!(identity.titles[2].version, u64::from(u32::MAX));
        assert_eq!(
            identity.build_id.as_deref(),
            Some(hex::encode([0xBBu8; 32]).as_str()),
            "an add-on with the highest version must not supply the main"
        );
    }

    #[test]
    fn zstd_compressed_main_is_decoded() {
        let dir = tempfile::tempdir().expect("tempdir");
        let bytes = container(&[pkg(BASE_TITLE, 0, 1, 0xDD, 1)]);
        let path = write_fixture(&dir, "zstd.nup", &bytes);

        let identity = identify(&path).expect("identify").expect("recognised");

        assert_eq!(
            identity.build_id.as_deref(),
            Some(hex::encode([0xDDu8; 32]).as_str())
        );
    }

    #[test]
    fn truncated_toc_is_rejected() {
        let dir = tempfile::tempdir().expect("tempdir");
        let mut bytes = container(&[pkg(BASE_TITLE, 0, 1, 0xAA, 0)]);
        bytes.truncate(0x80 + 0x40);
        let actual = bytes.len() as u64;
        put_u64(&mut bytes, 0x40, actual);
        let path = write_fixture(&dir, "truncated.nup", &bytes);

        assert_eq!(identify(&path).expect("identify"), None);
    }

    #[test]
    fn oversized_package_count_is_rejected() {
        let dir = tempfile::tempdir().expect("tempdir");
        let mut bytes = container(&[pkg(BASE_TITLE, 0, 1, 0xAA, 0)]);
        put_u32(&mut bytes, 0x48, u32::MAX);
        let path = write_fixture(&dir, "packages.nup", &bytes);

        assert_eq!(identify(&path).expect("identify"), None);
    }

    #[test]
    fn oversized_directory_count_is_rejected() {
        let dir = tempfile::tempdir().expect("tempdir");
        let mut bytes = container(&[pkg(BASE_TITLE, 0, 1, 0xAA, 0)]);
        patch_toc(&mut bytes, 0x08, &(1u64 << 40).to_le_bytes());
        let path = write_fixture(&dir, "dirs.nup", &bytes);

        assert_eq!(identify(&path).expect("identify"), None);
    }

    #[test]
    fn tampered_toc_is_rejected() {
        let dir = tempfile::tempdir().expect("tempdir");
        let mut bytes = container(&[pkg(BASE_TITLE, 0, 1, 0xAA, 0)]);
        // Rename the title without rehashing the TOC.
        bytes[0x80 + 0x30] ^= 0xFF;
        let path = write_fixture(&dir, "tampered.nup", &bytes);

        assert_eq!(identify(&path).expect("identify"), None);
    }

    #[test]
    fn wrong_magic_is_rejected() {
        let dir = tempfile::tempdir().expect("tempdir");
        let mut bytes = container(&[pkg(BASE_TITLE, 0, 1, 0xAA, 0)]);
        bytes[0] = b'Z';
        let path = write_fixture(&dir, "wrong.nup", &bytes);

        assert_eq!(identify(&path).expect("identify"), None);
    }

    #[test]
    fn unknown_format_major_is_rejected() {
        let dir = tempfile::tempdir().expect("tempdir");
        let mut bytes = container(&[pkg(BASE_TITLE, 0, 1, 0xAA, 0)]);
        bytes[3] = 2;
        let path = write_fixture(&dir, "v2.nup", &bytes);

        assert_eq!(identify(&path).expect("identify"), None);
    }

    #[test]
    fn ascii_copy_is_rejected() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = write_fixture(
            &dir,
            "copy.nup",
            b"NUP\\x01 is a binary container, not a text file.\n",
        );

        assert_eq!(identify(&path).expect("identify"), None);
    }

    #[test]
    fn text_mode_copy_is_rejected() {
        let dir = tempfile::tempdir().expect("tempdir");
        // An ASCII-mode transfer rewrites every LF as CRLF and inflates the
        // file, so the declared length no longer matches. Plant one LF in the
        // blob first: the real fixture is all zeroes and would be unchanged.
        let mut bytes = container(&[pkg(BASE_TITLE, 0, 1, 0xAA, 0)]);
        let last = bytes.len() - 1;
        bytes[last] = b'\n';
        let mut mangled = Vec::with_capacity(bytes.len() + 16);
        for byte in bytes {
            if byte == b'\n' {
                mangled.push(b'\r');
            }
            mangled.push(byte);
        }
        let path = write_fixture(&dir, "mangled.nup", &mangled);

        assert_eq!(identify(&path).expect("identify"), None);
    }
}
