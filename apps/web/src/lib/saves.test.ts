import { describe, expect, it } from "vitest";
import {
  flattenSavePages,
  matchesSaveFilter,
  openConflictCount,
  promoteRows,
  saveFilterParams,
  savePageStats,
  selectionBytes,
  splitSaveSelection,
  unpromoteRows,
  visibleSaves,
  type SaveFilter,
} from "@/lib/saves";
import type { GlobalSave, GlobalSavePage } from "@/lib/types";

function save(overrides: Partial<GlobalSave> & Pick<GlobalSave, "id">): GlobalSave {
  const { id, ...rest } = overrides;
  return {
    id,
    gameId: 1,
    gameTitle: "Outer Wilds",
    versionId: null,
    label: `save ${id}`,
    fileName: `save-${id}.zip`,
    size: 1024,
    sha256: "a".repeat(64),
    createdAt: "2026-11-01T10:00:00Z",
    source: "auto",
    deviceId: null,
    deviceLabel: null,
    pinned: false,
    conflictOf: null,
    isLatest: false,
    isPrimary: false,
    openConflictId: null,
    ...rest,
  };
}

const page = (items: GlobalSave[], nextCursor: string | null = null): GlobalSavePage => ({
  items,
  nextCursor,
});

describe("save filters", () => {
  it("maps the five filters onto the query the API accepts", () => {
    expect(saveFilterParams("all")).toEqual({});
    expect(saveFilterParams("manual")).toEqual({ source: "manual" });
    expect(saveFilterParams("auto")).toEqual({ source: "auto" });
    // The pointer is its own server filter: `pinned` is a different set, since
    // a restore point can be pinned without being the primary save.
    expect(saveFilterParams("primary")).toEqual({ primary: true });
    expect(saveFilterParams("conflicts")).toEqual({ conflict: "open" });
  });

  it("keeps only pointer targets for the primary filter", () => {
    const rows = [
      save({ id: 1, isPrimary: true }),
      save({ id: 2 }),
      // Pinned but not promoted: a restore point, not the primary save.
      save({ id: 3, pinned: true, isPrimary: false }),
    ];
    const filters: SaveFilter[] = ["all", "manual", "auto", "conflicts"];
    for (const filter of filters) {
      expect(rows.filter((row) => matchesSaveFilter(row, filter))).toHaveLength(3);
    }
    expect(rows.filter((row) => matchesSaveFilter(row, "primary")).map((row) => row.id)).toEqual([1]);
  });

  it("counts distinct open conflicts in one page", () => {
    expect(openConflictCount(undefined)).toBe(0);
    expect(openConflictCount(page([]))).toBe(0);
    expect(
      openConflictCount(
        page([
          save({ id: 1, openConflictId: 9 }),
          save({ id: 2, openConflictId: 9 }),
          save({ id: 3, openConflictId: 4 }),
          save({ id: 4 }),
        ]),
      ),
    ).toBe(2);
  });
});

describe("pages", () => {
  it("flattens pages in server order", () => {
    const pages = [page([save({ id: 3 }), save({ id: 2 })]), page([save({ id: 1 })])];
    expect(flattenSavePages(pages).map((row) => row.id)).toEqual([3, 2, 1]);
  });

  it("drops a duplicate row from a shifted keyset boundary", () => {
    const pages = [page([save({ id: 3 }), save({ id: 2 })]), page([save({ id: 2 }), save({ id: 1 })])];
    expect(flattenSavePages(pages).map((row) => row.id)).toEqual([3, 2, 1]);
  });

  it("serves the primary view from the same pages", () => {
    const pages = [page([save({ id: 3 }), save({ id: 2, isPrimary: true })]), page([save({ id: 1 })])];
    expect(visibleSaves(pages, "primary").map((row) => row.id)).toEqual([2]);
    expect(visibleSaves(undefined, "all")).toEqual([]);
  });
});

describe("loaded counts", () => {
  it("counts games, bytes, primaries and distinct open conflicts", () => {
    const stats = savePageStats([
      save({ id: 1, gameId: 1, size: 1024, isPrimary: true }),
      save({ id: 2, gameId: 1, size: 2048 }),
      save({ id: 3, gameId: 2, size: 512, openConflictId: 9 }),
      save({ id: 4, gameId: 2, size: 256, openConflictId: 9 }),
    ]);
    expect(stats).toEqual({ count: 4, games: 2, bytes: 3840, primary: 1, conflicts: 1 });
  });

  it("reports zeroes for an empty page", () => {
    expect(savePageStats([])).toEqual({ count: 0, games: 0, bytes: 0, primary: 0, conflicts: 0 });
  });
});

describe("selection", () => {
  const rows = [
    save({ id: 1, size: 100 }),
    save({ id: 2, size: 200, openConflictId: 7 }),
    save({ id: 3, size: 300 }),
  ];

  it("names the rows an open conflict blocks before deleting", () => {
    const split = splitSaveSelection(rows, new Set([1, 2, 3]));
    expect(split.selected.map((row) => row.id)).toEqual([1, 2, 3]);
    expect(split.deletable.map((row) => row.id)).toEqual([1, 3]);
    expect(split.blocked.map((row) => row.id)).toEqual([2]);
  });

  it("ignores ids that are no longer loaded", () => {
    const split = splitSaveSelection(rows, new Set([99]));
    expect(split.selected).toEqual([]);
    expect(selectionBytes(rows, new Set([99]))).toBe(0);
  });

  it("sums the selected bytes only", () => {
    expect(selectionBytes(rows, new Set([1, 3]))).toBe(400);
    expect(selectionBytes(rows, new Set())).toBe(0);
  });
});

describe("optimistic cache edits", () => {
  const rows = [
    save({ id: 1, gameId: 10, isPrimary: true, pinned: true }),
    save({ id: 2, gameId: 10 }),
    save({ id: 3, gameId: 11, isPrimary: true, pinned: true }),
  ];

  it("moves the primary flag inside one game and leaves the others alone", () => {
    const next = promoteRows(rows, 10, 2);
    expect(next.filter((row) => row.gameId === 10).map((row) => [row.id, row.isPrimary, row.pinned])).toEqual([
      [1, false, true],
      [2, true, true],
    ]);
    expect(next[2].isPrimary).toBe(true);
  });

  it("clears every primary of that game on unpromote", () => {
    const next = unpromoteRows(rows, 10);
    expect(next.map((row) => row.isPrimary)).toEqual([false, false, true]);
  });
});
