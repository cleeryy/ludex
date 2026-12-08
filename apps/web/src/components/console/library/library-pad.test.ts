import { describe, expect, it } from "vitest";
import { libraryPadIntent } from "./library-pad";

const base = {
  surface: "library" as const,
  zone: "library" as const,
  level: { kind: "library" as const },
  overlay: false,
};

describe("library pad X/Y routing (M4-A-R)", () => {
  it("consumes pad menu/downloads as filter/sort on the library grid", () => {
    expect(libraryPadIntent("menu", base)).toBe("filter");
    expect(libraryPadIntent("downloads", base)).toBe("sort");
  });

  it("keeps the global meaning everywhere else", () => {
    expect(libraryPadIntent("menu", { ...base, surface: "home" })).toBeNull();
    expect(libraryPadIntent("downloads", { ...base, surface: "home" })).toBeNull();
    expect(libraryPadIntent("menu", { ...base, zone: "actions" })).toBeNull();
    expect(libraryPadIntent("menu", { ...base, overlay: true })).toBeNull();
    expect(libraryPadIntent("menu", { ...base, level: { kind: "app", id: "settings" } })).toBeNull();
    expect(libraryPadIntent("menu", { ...base, surface: "game" })).toBeNull();
  });
});
