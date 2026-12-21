// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Desktop login screen.
 *
 * A remote desktop server signs in only through its web page: the screen opens
 * the login page in the system browser and waits for the handoff. The local
 * mode and the browser login form keep working as before.
 */

const nativeMock = vi.hoisted(() => ({
  native: true,
  oidcLoginStart: vi.fn(),
  oidcLoginPoll: vi.fn(),
  oidcLoginCancel: vi.fn(async () => undefined),
  openExternalUrl: vi.fn(async () => undefined),
}));

vi.mock("@/lib/native", () => ({
  isNative: () => nativeMock.native,
  native: {
    oidcLoginStart: nativeMock.oidcLoginStart,
    oidcLoginPoll: nativeMock.oidcLoginPoll,
    oidcLoginCancel: nativeMock.oidcLoginCancel,
    openExternalUrl: nativeMock.openExternalUrl,
  },
}));

const authMock = vi.hoisted(() => ({
  serverMode: "remote" as "local" | "remote" | null,
  serverUrl: "https://ludex.example.com",
  user: null,
  setup: { serverName: "Ludex", version: "0.6.0", needsSetup: false },
  setHoldLogin: vi.fn(),
  signIn: vi.fn(),
  completeMfaSignIn: vi.fn(),
  signInWithOidc: vi.fn(async () => undefined),
}));

vi.mock("@/state/auth", () => ({
  useAuth: () => authMock,
}));

vi.mock("@/lib/api", () => ({
  api: {
    config: async () => ({ features: { oidc: false }, oidcDisplayName: null, defaultLocale: null }),
    oidcStartUrl: () => "https://ludex.example.com/api/auth/oidc/start",
    serverOrigin: () => "https://ludex.example.com",
  },
  assetUrl: (path: string | null) => path,
  USING_MOCKS: false,
}));

vi.mock("@/lib/i18n", () => ({
  t: (key: string) => key,
  tr: (key: string) => key,
}));

vi.mock("@/components/auth-layout", () => ({
  AuthLayout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

import { LoginScreen } from "./login";

const STATE = "B".repeat(43);

function renderLogin() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/login"]}>
        <LoginScreen />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  nativeMock.native = true;
  authMock.serverMode = "remote";
  authMock.serverUrl = "https://ludex.example.com";
  nativeMock.oidcLoginStart.mockReset();
  nativeMock.oidcLoginPoll.mockReset();
  nativeMock.oidcLoginCancel.mockClear();
  nativeMock.openExternalUrl.mockClear();
  authMock.signInWithOidc.mockClear();
});

afterEach(cleanup);

describe("remote desktop login", () => {
  it("opens the server login in the browser and hides the password form", async () => {
    nativeMock.oidcLoginStart.mockResolvedValue({
      sessionId: STATE,
      webLoginUrl: "https://ludex.example.com/#/login",
      expiresAt: "2026-12-21T10:05:00Z",
    });
    nativeMock.oidcLoginPoll.mockImplementation(() => new Promise(() => {}));

    renderLogin();

    await waitFor(() =>
      expect(nativeMock.oidcLoginStart).toHaveBeenCalledWith("https://ludex.example.com", "login"),
    );
    expect(screen.queryByLabelText("Username")).toBeNull();
    expect(screen.queryByLabelText("Password")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Waiting for your browser");

    fireEvent.click(screen.getByRole("button", { name: "Open the browser again" }));
    await waitFor(() =>
      expect(nativeMock.openExternalUrl).toHaveBeenCalledWith(
        `https://ludex.example.com/#/login?desktop_state=${STATE}`,
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(nativeMock.oidcLoginCancel).toHaveBeenCalledWith(STATE));
    expect(screen.queryByRole("status")).toBeNull();
    // Cancel stops polling and leaves a relaunch action.
    const retry = screen.getByRole("button", { name: "Try again" });
    fireEvent.click(retry);
    await waitFor(() => expect(nativeMock.oidcLoginStart).toHaveBeenCalledTimes(2));
  });

  it("offers Try again and reports a failed browser launch", async () => {
    nativeMock.oidcLoginStart.mockRejectedValue(new Error("Could not open your browser"));

    renderLogin();

    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Could not open your browser"));
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Open the browser again" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("relaunches the handoff when the login screen mounts again after sign-out or 401", async () => {
    nativeMock.oidcLoginStart.mockResolvedValue({
      sessionId: STATE,
      webLoginUrl: "https://ludex.example.com/#/login",
      expiresAt: "2026-12-21T10:05:00Z",
    });
    nativeMock.oidcLoginPoll.mockImplementation(() => new Promise(() => {}));

    const first = renderLogin();
    await waitFor(() => expect(nativeMock.oidcLoginStart).toHaveBeenCalledTimes(1));
    first.unmount();

    renderLogin();
    await waitFor(() => expect(nativeMock.oidcLoginStart).toHaveBeenCalledTimes(2));
  });
});

describe("local and browser login", () => {
  it("keeps the password form in local mode", async () => {
    authMock.serverMode = "local";
    authMock.serverUrl = "http://127.0.0.1:41000";

    renderLogin();

    expect(screen.getByLabelText("Username")).toBeTruthy();
    expect(screen.getByLabelText("Password")).toBeTruthy();
    expect(nativeMock.oidcLoginStart).not.toHaveBeenCalled();
  });

  it("keeps the browser form outside the desktop shell", async () => {
    nativeMock.native = false;

    renderLogin();

    expect(screen.getByLabelText("Username")).toBeTruthy();
    expect(nativeMock.oidcLoginStart).not.toHaveBeenCalled();
  });
});
