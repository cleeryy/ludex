import type { GlobalSave, GlobalSavePage, GlobalSavesQuery } from "@/lib/types";

/**
 * Account-wide save manager rules (#393).
 *
 * The server owns search, source, pinned, primary and conflict filtering plus
 * keyset paging, so each chip is one query parameter. The tests pin the
 * mapping and the optimistic cache edits.
 */

export type SaveFilter = "all" | "manual" | "auto" | "primary" | "conflicts";

export const SAVE_FILTERS: readonly SaveFilter[] = ["all", "manual", "auto", "primary", "conflicts"];

/** At most 50 snapshots per archive request; 100 per delete request. */
export const SAVE_ARCHIVE_MAX = 50;
export const SAVE_DELETE_MAX = 100;

/**
 * Server-side narrowing for a filter. `primary` asks for the rows named by the
 * per-game `save_primary` pointer; `pinned` is a different set, since a
 * restore point can be pinned without being the primary save.
 */
export function saveFilterParams(
  filter: SaveFilter,
): Pick<GlobalSavesQuery, "source" | "pinned" | "primary" | "conflict"> {
  switch (filter) {
    case "manual":
      return { source: "manual" };
    case "auto":
      return { source: "auto" };
    case "primary":
      return { primary: true };
    case "conflicts":
      return { conflict: "open" };
    case "all":
      return {};
  }
}

/**
 * Rows of the primary filter. The server already returned only pointer
 * targets; this pass keeps the cache coherent while an optimistic promote or
 * unpromote is in flight.
 */
export function matchesSaveFilter(item: Pick<GlobalSave, "isPrimary">, filter: SaveFilter): boolean {
  return filter === "primary" ? item.isPrimary : true;
}

/**
 * Flatten keyset pages, keeping server order and dropping a row that arrived
 * twice (a concurrent insert can shift a keyset boundary by one).
 */
export function flattenSavePages(pages: readonly GlobalSavePage[] | undefined): GlobalSave[] {
  if (!pages) return [];
  const seen = new Set<number>();
  const items: GlobalSave[] = [];
  for (const page of pages) {
    for (const item of page.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
  }
  return items;
}

/** The rows the ledger shows for one filter. */
export function visibleSaves(
  pages: readonly GlobalSavePage[] | undefined,
  filter: SaveFilter,
): GlobalSave[] {
  return flattenSavePages(pages).filter((item) => matchesSaveFilter(item, filter));
}

/**
 * Distinct open conflicts named by one page of the conflict filter. Shared by
 * the screen and the rail badge so both read the same `qk.saves.conflicts`
 * entry and neither invents a total the API does not expose.
 */
export function openConflictCount(page: GlobalSavePage | undefined): number {
  const ids = new Set<number>();
  for (const item of page?.items ?? []) {
    if (item.openConflictId !== null) ids.add(item.openConflictId);
  }
  return ids.size;
}

export interface SavePageStats {
  count: number;
  games: number;
  bytes: number;
  /** Rows carrying the per-game primary pointer. */
  primary: number;
  /** Distinct open conflicts named by the loaded rows. */
  conflicts: number;
}

/**
 * Counts over the loaded rows only. The screen labels them "loaded" and never
 * turns them into a total: the API exposes no COUNT.
 */
export function savePageStats(items: readonly GlobalSave[]): SavePageStats {
  const games = new Set<number>();
  const conflicts = new Set<number>();
  let bytes = 0;
  let primary = 0;
  for (const item of items) {
    games.add(item.gameId);
    bytes += item.size;
    if (item.isPrimary) primary += 1;
    if (item.openConflictId !== null) conflicts.add(item.openConflictId);
  }
  return { count: items.length, games: games.size, bytes, primary, conflicts: conflicts.size };
}

export interface SaveSelection {
  selected: GlobalSave[];
  /** Selected rows the delete route accepts. */
  deletable: GlobalSave[];
  /** Selected rows an open conflict still names; the server refuses them. */
  blocked: GlobalSave[];
}

/** Split a selection so the confirmation can name what will be skipped. */
export function splitSaveSelection(
  items: readonly GlobalSave[],
  selectedIds: ReadonlySet<number>,
): SaveSelection {
  const selected = items.filter((item) => selectedIds.has(item.id));
  return {
    selected,
    deletable: selected.filter((item) => item.openConflictId === null),
    blocked: selected.filter((item) => item.openConflictId !== null),
  };
}

/** Total bytes of the selected rows, for the batch bar. */
export function selectionBytes(items: readonly GlobalSave[], selectedIds: ReadonlySet<number>): number {
  return items.reduce((sum, item) => (selectedIds.has(item.id) ? sum + item.size : sum), 0);
}

/**
 * Optimistic cache edit for a successful promote: the target becomes the
 * primary of its game and every other row of that game loses the flag.
 */
export function promoteRows<T extends { id: number; gameId?: number; isPrimary?: boolean; pinned?: boolean }>(
  rows: readonly T[],
  gameId: number,
  snapshotId: number,
): T[] {
  return rows.map((row) =>
    row.gameId === gameId
      ? { ...row, isPrimary: row.id === snapshotId, pinned: row.id === snapshotId ? true : row.pinned }
      : row,
  );
}

/** Optimistic cache edit for an unpromote: no row of that game is primary. */
export function unpromoteRows<T extends { id: number; gameId?: number; isPrimary?: boolean }>(
  rows: readonly T[],
  gameId: number,
): T[] {
  return rows.map((row) => (row.gameId === gameId ? { ...row, isPrimary: false } : row));
}
