// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameDetail, RecompCandidate } from "@/lib/types";

/**
 * #393 render tests: the native-port plate only promises what Ludex can do.
 *
 * The server says whether the stored dump matches; there is no automated
 * setup, so the plate offers the project's guide and the check command, and a
 * different build gets a warning instead of an install button.
 */

const mocks = vi.hoisted(() => ({
  gameRecomp: vi.fn(),
  push: vi.fn(),
}));

// The plate under test is the browser build: no mock adapter, no setup flow.
vi.mock("@/lib/flags", () => ({ USING_MOCKS: false }));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { ...actual.api, gameRecomp: mocks.gameRecomp } };
});

vi.mock("@/state/toasts", () => ({
  useToast: () => ({ push: mocks.push }),
}));

import { NativePortPanel } from "@/components/game/native-port";

const GAME = { id: 20, kind: "rom", title: "The Legend of Zelda: Ocarina of Time" } as GameDetail;

const SUPPORTED: RecompCandidate = {
  entry: {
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
  },
  verdict: "supported",
  reason: "the build id matches the supported e0f3ccfa build",
};

const DIFFERENT: RecompCandidate = {
  entry: {
    ...SUPPORTED.entry,
    id: "recompia-pokopia-switch2",
    automation: "guide",
    project: { name: "Recompia", host: "github.com", repo: "Dittobyte/Recompia", license: "GPL-3.0" },
    match: {
      buildIdPrefix: "76a489f3bd3642fa5e18bd83d32c98bacc5f7d0e",
      gameCode: null,
      canonicalSha256: null,
      titleId: "0400A3A01EE4C000",
    },
    toolchain: { kind: "launcher", detect: [], check: [], build: [], requirements: ["Vulkan"] },
  },
  verdict: "differentBuild",
  reason: "build id 4d1c… does not start with 76a4…",
};

function Wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

let writeText: ReturnType<typeof vi.fn>;

beforeEach(() => {
  writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  mocks.gameRecomp.mockReset();
  mocks.push.mockReset();
});

afterEach(cleanup);

describe("native port plate", () => {
  it("draws nothing when the catalog has no candidate", async () => {
    mocks.gameRecomp.mockResolvedValue({ candidates: [] });
    const { container } = render(<NativePortPanel game={GAME} />, { wrapper: Wrapper });
    await waitFor(() => expect(mocks.gameRecomp).toHaveBeenCalledWith(20));
    expect(container.innerHTML).toBe("");
  });

  it("names the project, license, fingerprint and requirements of a supported build", async () => {
    mocks.gameRecomp.mockResolvedValue({ candidates: [SUPPORTED] });
    render(<NativePortPanel game={GAME} />, { wrapper: Wrapper });

    await screen.findByText("Longshot");
    expect(screen.getByText("Supported build")).toBeTruthy();
    expect(screen.getByText("GPL-3.0-or-later")).toBeTruthy();
    expect(screen.getByText("e0f3ccfa")).toBeTruthy();
    expect(screen.getByText("Vulkan 1.3")).toBeTruthy();
    expect(screen.getByText("longshot-builder check --game {game}")).toBeTruthy();

    const guide = screen.getByRole("link", { name: /Open setup guide/ });
    expect(guide.getAttribute("href")).toBe("https://git.magicbean.dev/MagicBeanDev/Longshot");
    expect(guide.className).toContain("bg-signal");
  });

  it("copies the check command with its placeholder intact", async () => {
    mocks.gameRecomp.mockResolvedValue({ candidates: [SUPPORTED] });
    render(<NativePortPanel game={GAME} />, { wrapper: Wrapper });

    fireEvent.click(await screen.findByRole("button", { name: /Copy check command/ }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith("longshot-builder check --game {game}"),
    );
    expect(mocks.push).toHaveBeenCalledWith({ title: "Command copied", tone: "success" });
  });

  it("warns about another dump build, names the expected fingerprint and offers no primary action", async () => {
    mocks.gameRecomp.mockResolvedValue({ candidates: [DIFFERENT] });
    render(<NativePortPanel game={GAME} />, { wrapper: Wrapper });

    await screen.findByText("Recompia");
    expect(screen.getByText("Different build")).toBeTruthy();
    expect(screen.getByText("A port exists, but for another dump build.")).toBeTruthy();
    expect(screen.getByText("Expected Build ID")).toBeTruthy();
    expect(screen.getByText("76a489f3bd3642fa5e18bd83d32c98bacc5f7d0e")).toBeTruthy();
    // The launcher publishes no CLI, so no copy button either.
    expect(screen.queryByRole("button", { name: /Copy check command/ })).toBeNull();

    const guide = screen.getByRole("link", { name: /Open setup guide/ });
    expect(guide.className).not.toContain("bg-signal");
  });

  it("lists several projects with the supported build first", async () => {
    mocks.gameRecomp.mockResolvedValue({ candidates: [DIFFERENT, SUPPORTED] });
    render(<NativePortPanel game={GAME} />, { wrapper: Wrapper });

    await screen.findByText("Longshot");
    const names = screen.getAllByRole("heading", { level: 4 }).map((heading) => heading.textContent);
    expect(names).toEqual(["Longshot", "Recompia"]);
    expect(screen.getByText("2 projects")).toBeTruthy();
    expect(screen.getByText("Supported build")).toBeTruthy();
    expect(screen.getByText("Different build")).toBeTruthy();
  });
});
