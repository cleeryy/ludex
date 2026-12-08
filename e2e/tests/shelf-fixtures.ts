/**
 * Deterministic archives for tests that need a real, scrollable shelf (#270).
 *
 * `scripts/e2e.sh` seeds one game, which is enough for a route or a form but
 * not for a console gate that presses Down seven times, pages the grid or asks
 * the backdrop to crossfade. Both the performance probe and the M4 library
 * gate seed their own shelf through this module: the archives are written into
 * `LUDEX_E2E_GAMES_DIR` and indexed with the same `/api/library/scan` a real
 * library uses. Nothing is injected through a test-only API.
 *
 * A STORED zip is written by hand so the E2E package gains no dependency;
 * STORED keeps the archive above the scanner's size floor even though the
 * payload is zeros.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { expect, type APIRequestContext } from "@playwright/test";

/** Above the scanner's 1 MiB minimum so every seeded archive indexes. */
export const SHELF_PAYLOAD_BYTES = 1_200_000;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
  name: string;
  data: Buffer;
}

/** A minimal STORED zip: local headers, central directory, end record. */
export function storedZip(entries: ZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const checksum = crc32(entry.data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x21, 12); // 1980-01-01
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(entry.data.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    locals.push(local, entry.data);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(entry.data.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30); // extra
    central.writeUInt16LE(0, 32); // comment
    central.writeUInt16LE(0, 34); // disk
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE(0, 38); // external attrs
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centrals.push(central);

    offset += local.length + entry.data.length;
  }

  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...locals, directory, end]);
}

/** Writes one archive; the filename is the title the console displays. */
export function seedArchive(directory: string, name: string, marker: string): string {
  const file = path.join(directory, `${name}.zip`);
  const zip = storedZip([
    { name: "readme.txt", data: Buffer.from(marker, "utf8") },
    { name: "payload.bin", data: Buffer.alloc(SHELF_PAYLOAD_BYTES, 0x30) },
  ]);
  writeFileSync(file, zip);
  return file;
}

export interface SeedShelfOptions {
  /** `LUDEX_E2E_GAMES_DIR`, the directory the server scans. */
  directory: string;
  /** Admin token from `LUDEX_E2E_TOKEN`. */
  token: string;
  /** Filename prefix; also the `q=` the helper polls with. */
  prefix: string;
  count: number;
  /** Marker slug written into `readme.txt`. */
  marker?: string;
  /**
   * Bookmark every seeded game. The console library opens on its first
   * non-empty shelf, which is Bookmarks once the suite has bookmarked the
   * archive; the perf probe leaves this off so its measurements see the All
   * games shelf exactly as the seed left it.
   */
  bookmark?: boolean;
  timeout?: number;
}

/**
 * Writes `count` archives, runs one scan and waits until the API returns them
 * all. Idempotent: a retry rewrites the same files and the poll returns early.
 */
export async function seedShelf(request: APIRequestContext, options: SeedShelfOptions): Promise<void> {
  const { directory, token, prefix, count, bookmark = false, timeout = 120_000 } = options;
  const marker = options.marker ?? prefix.toLowerCase().replaceAll(" ", "-");
  mkdirSync(directory, { recursive: true });
  for (let index = 1; index <= count; index += 1) {
    seedArchive(directory, `${prefix} ${String(index).padStart(2, "0")}`, `${marker}-${index}`);
  }

  const scan = await request.post("/api/library/scan", {
    headers: { Authorization: `Bearer ${token}` },
    data: {},
  });
  expect(scan.ok()).toBe(true);

  await expect
    .poll(
      async () => {
        const response = await request.get(`/api/games?q=${encodeURIComponent(prefix)}&limit=1`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok()) return -1;
        const payload = (await response.json()) as { total?: number };
        return payload.total ?? 0;
      },
      { timeout, message: `seeded shelf "${prefix}" was not indexed` },
    )
    .toBeGreaterThanOrEqual(count);

  if (!bookmark) return;
  const list = await request.get(`/api/games?q=${encodeURIComponent(prefix)}&limit=200`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(list.ok()).toBe(true);
  const payload = (await list.json()) as { items?: Array<{ id: number }> };
  for (const game of payload.items ?? []) {
    const response = await request.put(`/api/games/${game.id}/bookmark`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { bookmarked: true },
    });
    expect(response.ok()).toBe(true);
  }
}
