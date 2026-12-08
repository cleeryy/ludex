import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { GAME_SECONDARIES, GAME_TABS, flipFromRect } from "./game-surface-plan";

const source = fs.readFileSync(
  fileURLToPath(new URL("../surfaces/console-game-surface.tsx", import.meta.url)),
  "utf8",
);

describe("console game page plan (M4.2)", () => {
  it("ships two tabs: overview and your data, below the fold", () => {
    expect([...GAME_TABS]).toEqual(["overview", "data"]);
  });

  it("has round secondaries and no Back button", () => {
    expect([...GAME_SECONDARIES]).toEqual(["controller", "details"]);
    expect(source).not.toContain('t("Back")');
    expect(source).not.toContain("Manage");
  });

  it("removes the duplicated version/size/genre rows and the printed install path", () => {
    // The folder action may read `installPath` to decide whether to appear; the
    // page never prints the path nor the duplicated fact rows.
    expect(source).not.toContain('t("Install folder")');
    expect(source).not.toContain('t("Version")');
    expect(source).not.toContain('t("Genres")');
  });

  it("derives the FLIP start frame from the tile rect", () => {
    const frame = flipFromRect({ left: 100, top: 200, width: 240, height: 360 }, { width: 1920, height: 1080 });
    expect(frame).not.toBeNull();
    expect(frame!.scale).toBeCloseTo(0.125, 4);
    expect(frame!.x).toBeCloseTo(100 + 120 - 960, 4);
    expect(frame!.y).toBeCloseTo(200 + 180 - 540, 4);
    expect(flipFromRect(null, { width: 1920, height: 1080 })).toBeNull();
    expect(flipFromRect({ left: 0, top: 0, width: 0, height: 0 }, { width: 1920, height: 1080 })).toBeNull();
  });
});
