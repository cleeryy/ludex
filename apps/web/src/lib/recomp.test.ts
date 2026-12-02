import { describe, expect, it } from "vitest";
import type { RecompCandidate, RecompEntry } from "@/lib/types";
import {
  recompCheckCommand,
  recompExpectedFingerprint,
  recompFingerprints,
  recompProjectUrl,
  recompVerdictLabel,
  sortRecompCandidates,
} from "@/lib/recomp";

function entry(patch: Partial<RecompEntry> = {}): RecompEntry {
  return {
    id: "longshot-oot-switch2",
    title: "The Legend of Zelda: Ocarina of Time (Switch 2)",
    platform: "switch2",
    automation: "cli",
    project: {
      name: "Longshot",
      host: "git.magicbean.dev",
      repo: "MagicBeanDev/Longshot",
      license: "GPL-3.0-or-later",
    },
    match: {
      buildIdPrefix: "e0f3ccfa",
      gameCode: null,
      canonicalSha256: null,
      titleId: "0400486024DEC000",
    },
    toolchain: {
      kind: "builder",
      detect: ["longshot-builder"],
      check: ["longshot-builder", "check", "--game", "{game}"],
      build: ["longshot-builder", "build", "--profile", "{profile}", "--game", "{game}"],
      requirements: ["Vulkan 1.3", "16 GB RAM"],
    },
    notes: "",
    ...patch,
  };
}

function candidate(verdict: RecompCandidate["verdict"], id: string): RecompCandidate {
  return { entry: entry({ id }), verdict, reason: "…" };
}

describe("recomp fingerprints", () => {
  it("orders the build id before the program id and keeps every published rule", () => {
    expect(recompFingerprints(entry())).toEqual([
      { key: "buildId", value: "e0f3ccfa" },
      { key: "titleId", value: "0400486024DEC000" },
    ]);
  });

  it("falls back to the cartridge game code for N64 ports", () => {
    const n64 = entry({
      match: { buildIdPrefix: null, gameCode: "NZSE", canonicalSha256: null, titleId: null },
    });
    expect(recompFingerprints(n64)).toEqual([{ key: "gameCode", value: "NZSE" }]);
    expect(recompExpectedFingerprint(n64)).toEqual({ key: "gameCode", value: "NZSE" });
  });

  it("has no expected fingerprint when the catalog declares none", () => {
    const empty = entry({
      match: { buildIdPrefix: null, gameCode: null, canonicalSha256: null, titleId: null },
    });
    expect(recompExpectedFingerprint(empty)).toBeNull();
  });
});

describe("recomp project", () => {
  it("builds the guide URL from the host and the repo path", () => {
    expect(recompProjectUrl(entry().project)).toBe("https://git.magicbean.dev/MagicBeanDev/Longshot");
  });

  it("does not double the scheme or the slash", () => {
    expect(
      recompProjectUrl({
        name: "Recompia",
        host: "https://github.com/",
        repo: "/Dittobyte/Recompia",
        license: "GPL-3.0",
      }),
    ).toBe("https://github.com/Dittobyte/Recompia");
  });
});

describe("recomp commands", () => {
  it("joins the check vector and keeps the {game} placeholder", () => {
    expect(recompCheckCommand(entry())).toBe("longshot-builder check --game {game}");
  });

  it("returns null when the project ships a launcher with no CLI", () => {
    const launcher = entry({ toolchain: { ...entry().toolchain, check: [] } });
    expect(recompCheckCommand(launcher)).toBeNull();
  });
});

describe("recomp candidates", () => {
  it("lists supported builds first and keeps catalog order inside a verdict", () => {
    const sorted = sortRecompCandidates([
      candidate("differentBuild", "b"),
      candidate("supported", "a"),
      candidate("differentBuild", "c"),
    ]);
    expect(sorted.map((row) => row.entry.id)).toEqual(["a", "b", "c"]);
  });

  it("names each verdict", () => {
    expect(recompVerdictLabel("supported")).toBe("Supported build");
    expect(recompVerdictLabel("differentBuild")).toBe("Different build");
    expect(recompVerdictLabel("unknown")).toBe("Not checked");
  });
});
