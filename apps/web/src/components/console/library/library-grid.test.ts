// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { libraryColumns, libraryRowHeight } from "./LibraryGrid";

/**
 * M4.1 grid invariants. The column count is the design rule (7 above 1600 px,
 * 5 below); the row height is fixed from the tile and the title reserve so a
 * focused title can never reflow the next row (the M4-R A.1 bug).
 */
describe("console library grid geometry", () => {
  it("ships 7 columns at 1080p and 5 at 720p", () => {
    expect(libraryColumns(1920)).toBe(7);
    expect(libraryColumns(1728)).toBe(7);
    expect(libraryColumns(1280)).toBe(5);
    expect(libraryColumns(1000)).toBe(5);
  });

  it("keeps a fixed row height independent of the focused title", () => {
    // 224u tile, 24u gap, 36u title reserve at 1080p.
    expect(libraryRowHeight(224, 1)).toBe(336 + 60);
    // 720p: the unit shrinks and the row follows it.
    expect(libraryRowHeight(161.28, 0.72)).toBeCloseTo(241.92 + 43.2, 4);
  });
});
