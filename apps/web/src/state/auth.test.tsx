// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { qk } from "@/lib/query-keys";
import type { User } from "@/lib/types";

/**
 * The webview token store and the native desktop session must not drift.
 *
 * The native cloud-save sync reads the profile secret, not the webview token, so
 * every sign-in path has to write the session through `persist_session`, and
 * sign-out has to drop it again through `clear_session`. These tests pin that
 * contract for the desktop; a browser never calls a native command.
 */

const mocks = vi.hoisted(() => {
  let stored: string | null = null;
  return {
    native: true,
    settings: {
      serverUrl: "http://127.0.0.1:41000",
      token: "boot-token",
      mode: "local",
    } as { serverUrl: string; token: string | null; mode: "local" | "remote" },
    persistSession: vi.fn(async () => null),
    clearSession: vi.fn(async () => null),
    setApiBase: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(async () => undefined),
    tokenStore: {
      get: () => stored,
      set: (next: string) => {
        stored = next;
      },
      clear: () => {
        stored = null;
      },
    },
    user: {
      id: 1,
      username: "mara",
      email: null,
      role: "admin",
      activated: true,
      avatarUrl: null,
      createdAt: "2026-11-01T00:00:00Z",
      source: "local",
      oidcIssuer: null,
      ageLimit: null,
      onboardingCompletedAt: null,
      onboardingStep: 0,
      locale: null,
      mfaEnabled: false,
      mustChangePassword: false,
    } satisfies User,
  };
});

vi.mock("@/lib/native", () => ({
  isNative: () => mocks.native,
  native: {
    persistSession: mocks.persistSession,
    clearSession: mocks.clearSession,
    getSettings: async () => mocks.settings,
  },
}));

vi.mock("@/lib/api", () => ({
  api: {
    setupStatus: async () => ({ needsSetup: false, serverName: "Ludex", version: "0.6.0" }),
    config: async () => ({ defaultLocale: null }),
    me: async () => mocks.user,
    login: mocks.login,
    logout: mocks.logout,
  },
  setApiBase: mocks.setApiBase,
  tokenStore: mocks.tokenStore,
  UNAUTHORIZED_EVENT: "ludex:unauthorized",
}));

vi.mock("@/lib/servers", () => ({
  bootstrapBrowserServer: vi.fn(),
}));

vi.mock("@/lib/i18n", () => ({
  applyAccountLocale: async () => undefined,
  applyServerDefaultLocale: async () => undefined,
  chooseAccountLocale: async () => undefined,
  t: (key: string) => key,
}));

import { AuthProvider, useAuth } from "@/state/auth";

function Probe() {
  const { adoptSession, signIn, signOut, serverMode, serverUrl, retryBoot } = useAuth();
  return (
    <div>
      <output data-testid="server-mode">{serverMode ?? "none"}</output>
      <output data-testid="server-url">{serverUrl ?? "none"}</output>
      <button
        onClick={() =>
          void adoptSession({ serverUrl: "https://ludex.example.com", token: "jwt-fresh" })
        }
      >
        adopt
      </button>
      <button onClick={() => void signIn("mara", "secret")}>sign in</button>
      <button onClick={() => void signOut()}>sign out</button>
      <button onClick={() => retryBoot()}>retry</button>
    </div>
  );
}

function renderAuth(client: QueryClient = new QueryClient()) {
  render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <Probe />
      </AuthProvider>
    </QueryClientProvider>,
  );
  return client;
}

beforeEach(() => {
  mocks.native = true;
  mocks.settings = {
    serverUrl: "http://127.0.0.1:41000",
    token: "boot-token",
    mode: "local",
  };
  mocks.persistSession.mockClear();
  mocks.clearSession.mockClear();
  mocks.setApiBase.mockClear();
  mocks.login.mockReset();
  mocks.logout.mockClear();
  mocks.tokenStore.clear();
});

afterEach(cleanup);

describe("desktop session persistence", () => {
  it("writes an adopted session to the native copy", async () => {
    renderAuth();
    const adopt = await screen.findByRole("button", { name: "adopt" });
    fireEvent.click(adopt);

    await waitFor(() =>
      expect(mocks.persistSession).toHaveBeenCalledWith(
        "https://ludex.example.com",
        "jwt-fresh",
      ),
    );
    // The page session is not blocked on the desktop write.
    expect(mocks.setApiBase).toHaveBeenCalledWith("https://ludex.example.com");
  });

  it("persists a password sign-in against the shell's server", async () => {
    mocks.login.mockResolvedValue({ token: "jwt-signin", user: mocks.user });
    renderAuth();
    const signIn = await screen.findByRole("button", { name: "sign in" });
    fireEvent.click(signIn);

    await waitFor(() =>
      expect(mocks.persistSession).toHaveBeenCalledWith(
        "http://127.0.0.1:41000",
        "jwt-signin",
      ),
    );
  });

  it("clears the desktop session and its cached save state on sign-out", async () => {
    const client = new QueryClient();
    // A panel left open before sign-out has this in its cache.
    client.setQueryData(qk.cloudSaveStatus.forGame(7), { stale: true });
    client.setQueryData(qk.saves.forGame(7), []);
    renderAuth(client);

    const signOut = await screen.findByRole("button", { name: "sign out" });
    fireEvent.click(signOut);

    await waitFor(() => expect(mocks.clearSession).toHaveBeenCalledTimes(1));
    expect(client.getQueryData(qk.cloudSaveStatus.forGame(7))).toBeUndefined();
    expect(client.getQueryData(qk.saves.forGame(7))).toBeUndefined();
    // The webview token is gone too.
    expect(mocks.tokenStore.get()).toBeNull();
  });

  it("never calls a native command from the browser", async () => {
    mocks.native = false;
    renderAuth();
    const adopt = await screen.findByRole("button", { name: "adopt" });
    fireEvent.click(adopt);

    await waitFor(() => expect(mocks.setApiBase).toHaveBeenCalled());
    expect(mocks.persistSession).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "sign out" }));
    await waitFor(() => expect(mocks.logout).toHaveBeenCalled());
    expect(mocks.clearSession).not.toHaveBeenCalled();
  });
});

describe("active desktop server", () => {
  it("exposes the mode and URL read from the native settings at boot", async () => {
    renderAuth();

    await waitFor(() => expect(screen.getByTestId("server-mode").textContent).toBe("local"));
    expect(screen.getByTestId("server-url").textContent).toBe("http://127.0.0.1:41000");
  });

  it("refreshes the active server after adopting a saved remote session", async () => {
    renderAuth();
    await waitFor(() => expect(screen.getByTestId("server-mode").textContent).toBe("local"));

    // The first-run wizard saves the remote server before adopting the claimed
    // session; the login screen must then know it is a remote desktop.
    mocks.settings = {
      serverUrl: "https://ludex.example.com",
      token: "jwt-fresh",
      mode: "remote",
    };
    fireEvent.click(screen.getByRole("button", { name: "adopt" }));

    await waitFor(() => expect(screen.getByTestId("server-mode").textContent).toBe("remote"));
    expect(screen.getByTestId("server-url").textContent).toBe("https://ludex.example.com");
  });

  it("reads the native settings again on retryBoot", async () => {
    renderAuth();
    await waitFor(() => expect(screen.getByTestId("server-mode").textContent).toBe("local"));

    mocks.settings = {
      serverUrl: "https://other.example.com",
      token: null,
      mode: "remote",
    };
    fireEvent.click(screen.getByRole("button", { name: "retry" }));

    await waitFor(() => expect(screen.getByTestId("server-mode").textContent).toBe("remote"));
    expect(screen.getByTestId("server-url").textContent).toBe("https://other.example.com");
  });
});
