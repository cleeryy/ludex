// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OnboardingWizard } from "@/components/onboarding/onboarding-wizard";
import { OPEN_ONBOARDING_EVENT } from "@/lib/onboarding";

const state = vi.hoisted(() => ({
  user: {
    id: 7,
    username: "mara",
    email: "mara@example.com",
    role: "admin",
    createdAt: "2026-01-01T00:00:00Z",
    onboardingCompletedAt: "2026-01-02T00:00:00Z",
    onboardingStep: 0,
  },
  updateOnboarding: vi.fn(async () => {}),
}));

const input = vi.hoisted(() => ({ scope: null as null | { onAction?: (action: string) => void } }));

vi.mock("@/state/auth", () => ({
  useAuth: () => ({
    user: state.user,
    setup: { serverName: "Ludex", version: "0.6.0" },
    updateOnboarding: state.updateOnboarding,
  }),
  useIsAdmin: () => true,
}));

vi.mock("@/components/console/input/input-provider", () => ({
  useInputScope: (scope: { onAction?: (action: string) => void }) => {
    input.scope = scope;
  },
}));

vi.mock("@/lib/api", () => ({
  api: {
    folders: async () => ({ gamesDir: "/srv/ludex/games", mediaDir: "/srv/ludex/media", dataDir: "/srv/ludex/data" }),
    stats: async () => ({ games: 18, versions: 22, totalBytes: 0, users: 1, byState: {} }),
    scanStatus: async () => ({ running: false, finishedAt: "2026-01-02T00:00:00Z" }),
    listGlobalSaves: async () => ({ items: [], nextCursor: null }),
  },
}));

function openTour() {
  act(() => {
    window.dispatchEvent(new CustomEvent(OPEN_ONBOARDING_EVENT, { detail: { restart: true } }));
  });
}

function renderWizard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/"]}>
        <OnboardingWizard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  state.user.onboardingCompletedAt = "2026-01-02T00:00:00Z";
  state.updateOnboarding.mockClear();
  input.scope = null;
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("onboarding wizard", () => {
  it("reopens at the first step when Settings asks for a replay", async () => {
    renderWizard();
    expect(screen.queryByRole("heading", { name: "Welcome to Ludex" })).toBeNull();
    openTour();
    expect(await screen.findByRole("heading", { name: "Welcome to Ludex" })).toBeTruthy();
    expect(state.updateOnboarding).toHaveBeenCalledWith({ completed: false, step: 0 });
  });

  it("advances with A and goes back with B", async () => {
    renderWizard();
    openTour();
    await screen.findByRole("heading", { name: "Welcome to Ludex" });

    act(() => input.scope?.onAction?.("confirm"));
    expect(await screen.findByRole("heading", { name: "Connect your server" })).toBeTruthy();

    act(() => input.scope?.onAction?.("back"));
    expect(await screen.findByRole("heading", { name: "Welcome to Ludex" })).toBeTruthy();
  });

  it("closes on B at the first step and on Escape", async () => {
    renderWizard();
    openTour();
    await screen.findByRole("heading", { name: "Welcome to Ludex" });
    act(() => input.scope?.onAction?.("back"));
    expect(screen.queryByRole("heading", { name: "Welcome to Ludex" })).toBeNull();

    openTour();
    await screen.findByRole("heading", { name: "Welcome to Ludex" });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("heading", { name: "Welcome to Ludex" })).toBeNull();
  });
});
