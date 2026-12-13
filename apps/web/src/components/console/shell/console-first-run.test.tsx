// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  createDevicePairing: vi.fn(async () => ({
    code: "ABC234",
    state: "state-01234567890123456789012345678901",
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
    intervalSeconds: 5,
  })),
  claimDesktopHandoff: vi.fn(async () => {
    throw Object.assign(new Error("pending"), { status: 410 });
  }),
}));

vi.mock("@/lib/api", () => ({
  api,
  USING_MOCKS: false,
  tokenStore: { get: () => null, set: () => undefined, clear: () => undefined },
}));
vi.mock("@/state/auth", () => ({
  useAuth: () => ({ signInWithOidc: vi.fn(async () => undefined) }),
}));

import { InputProvider } from "@/components/console/input/input-provider";
import { PairingGate, ConsoleFirstRun, markFirstRunDone } from "./console-first-run";
import { EmptyLibrary } from "@/components/console/surfaces/console-empty-library";

function wrap(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <InputProvider>{ui}</InputProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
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
  window.localStorage.clear();
});

afterEach(cleanup);

describe("pairing gate (M6-C.1)", () => {
  it("shows the minted code, the server address and the account way out", async () => {
    const onUseAccount = vi.fn();
    const { container } = wrap(<PairingGate serverAddress="192.168.1.20:8080" onUseAccount={onUseAccount} />);
    await waitFor(() => expect(api.createDevicePairing).toHaveBeenCalled());
    expect(container.querySelector("[data-bp-pairing-code='true']")?.textContent).toBe("ABC234");
    expect(container.querySelector("[data-bp-pairing-address='true']")?.textContent).toContain("192.168.1.20:8080");
    fireEvent.click(screen.getByRole("button", { name: "Or sign in with an account" }));
    expect(onUseAccount).toHaveBeenCalledTimes(1);
  });
});

describe("first-run display step (M6-C.2)", () => {
  it("finishes on Continue and persists the flag", async () => {
    const onDone = vi.fn();
    wrap(<ConsoleFirstRun onDone={onDone} />);
    expect(screen.getByText("Make yourself at home.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem("ludex.console.firstRunDone")).toBe("1");
  });

  it("markFirstRunDone round-trips", () => {
    markFirstRunDone();
    expect(window.localStorage.getItem("ludex.console.firstRunDone")).toBe("1");
  });
});

describe("empty library (M6-C.3)", () => {
  it("offers scan, install and change-account to an admin", () => {
    const onRescan = vi.fn();
    const { container } = wrap(
      <EmptyLibrary
        isAdmin
        onRescan={onRescan}
        onInstallApp={vi.fn()}
        onChangeAccount={vi.fn()}
      />,
    );
    expect(container.querySelectorAll("[data-bp-empty-action]")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Scan library" }));
    expect(onRescan).toHaveBeenCalledTimes(1);
  });

  it("hides the scan action from non-admins", () => {
    const { container } = wrap(
      <EmptyLibrary isAdmin={false} onRescan={vi.fn()} onInstallApp={vi.fn()} onChangeAccount={vi.fn()} />,
    );
    expect(container.querySelectorAll("[data-bp-empty-action]")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Scan library" })).toBeNull();
  });
});
