// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Desktop first-run wizard: a remote server signs in through its web page.
 *
 * The wizard asks `/api/setup/status` which page to open — login for an
 * existing server, setup for a server that still has no users — then runs the
 * browser handoff. There is no in-app password or administrator form anymore.
 */

const nativeMock = vi.hoisted(() => ({
  oidcLoginStart: vi.fn(),
  oidcLoginPoll: vi.fn(),
  oidcLoginCancel: vi.fn(async () => undefined),
  openExternalUrl: vi.fn(async () => undefined),
  getSettings: vi.fn(async () => null),
  saveSettings: vi.fn(async () => null),
  startLocalServer: vi.fn(),
  pickFolder: vi.fn(async () => null),
}));

const apiMock = vi.hoisted(() => ({
  setupStatus: vi.fn(),
  setApiBase: vi.fn(),
}));

vi.mock("@/lib/native", () => ({
  isNative: () => true,
  DEFAULT_LOCAL_SETTINGS: {
    mode: "local",
    serverUrl: "",
    token: null,
    gamesDir: null,
    installDir: "",
    downloadDir: "",
    serverPort: 0,
  },
  native: {
    oidcLoginStart: nativeMock.oidcLoginStart,
    oidcLoginPoll: nativeMock.oidcLoginPoll,
    oidcLoginCancel: nativeMock.oidcLoginCancel,
    openExternalUrl: nativeMock.openExternalUrl,
    getSettings: nativeMock.getSettings,
    saveSettings: nativeMock.saveSettings,
    startLocalServer: nativeMock.startLocalServer,
    pickFolder: nativeMock.pickFolder,
  },
}));

vi.mock("@/lib/api", () => ({
  api: {
    setupStatus: apiMock.setupStatus,
    config: async () => ({ features: { oidc: false }, oidcDisplayName: null }),
  },
  setApiBase: apiMock.setApiBase,
  tokenStore: { get: () => null, set: () => {}, clear: () => {} },
  USING_MOCKS: false,
}));

vi.mock("@/lib/i18n", () => ({
  t: (key: string) => key,
  tr: (key: string) => key,
}));

vi.mock("@/state/auth", () => ({
  useAuth: () => ({
    setup: { serverName: "Ludex", version: "0.6.0", needsSetup: true },
    nativeFirstRun: true,
    completeSetup: vi.fn(),
    adoptSession: vi.fn(),
    signInWithOidc: vi.fn(async () => undefined),
  }),
}));

vi.mock("@/components/auth-layout", () => ({
  AuthLayout: ({ children, footer }: { children: ReactNode; footer?: ReactNode }) => (
    <div>
      {children}
      {footer}
    </div>
  ),
}));

import { SetupScreen } from "./setup";

const STATE = "C".repeat(43);
const SERVER = "http://server:8080";

function renderSetup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/setup"]}>
        <SetupScreen />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function connectTo(url: string) {
  fireEvent.click(screen.getByRole("button", { name: /Connect to a server/ }));
  fireEvent.change(screen.getByLabelText("Server address"), { target: { value: url } });
  fireEvent.click(screen.getByRole("button", { name: "Connect" }));
  await waitFor(() => expect(apiMock.setupStatus).toHaveBeenCalledTimes(1));
}

beforeEach(() => {
  apiMock.setupStatus.mockReset();
  apiMock.setApiBase.mockClear();
  nativeMock.oidcLoginStart.mockReset();
  nativeMock.oidcLoginPoll.mockReset();
  nativeMock.oidcLoginCancel.mockClear();
  nativeMock.openExternalUrl.mockClear();
});

afterEach(cleanup);

describe("desktop setup wizard remote server", () => {
  it("hands a server with no users off to the browser setup page", async () => {
    apiMock.setupStatus.mockResolvedValue({ needsSetup: true, serverName: "Ludex", version: "0.6.0" });
    nativeMock.oidcLoginStart.mockResolvedValue({
      sessionId: STATE,
      webLoginUrl: `${SERVER}/#/setup`,
      expiresAt: "2026-12-21T10:05:00Z",
    });
    nativeMock.oidcLoginPoll.mockImplementation(() => new Promise(() => {}));

    renderSetup();
    await connectTo(SERVER);

    await waitFor(() => expect(nativeMock.oidcLoginStart).toHaveBeenCalledWith(SERVER, "setup"));
    expect(apiMock.setApiBase).toHaveBeenCalledWith(SERVER);
    // No in-app administrator form: the account is created on the web page.
    expect(screen.queryByRole("heading", { name: "Create the administrator" })).toBeNull();
    expect(screen.getByText(`${SERVER}/#/setup?desktop_state=${STATE}`)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open the browser again" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Open the browser again" }));
    await waitFor(() =>
      expect(nativeMock.openExternalUrl).toHaveBeenCalledWith(`${SERVER}/#/setup?desktop_state=${STATE}`),
    );

    fireEvent.click(screen.getByRole("button", { name: "Use another address" }));
    expect(screen.getByLabelText("Server address")).toBeTruthy();
  });

  it("hands an existing server off to its browser login page", async () => {
    apiMock.setupStatus.mockResolvedValue({ needsSetup: false, serverName: "Ludex", version: "0.6.0" });
    nativeMock.oidcLoginStart.mockResolvedValue({
      sessionId: STATE,
      webLoginUrl: `${SERVER}/#/login`,
      expiresAt: "2026-12-21T10:05:00Z",
    });
    nativeMock.oidcLoginPoll.mockImplementation(() => new Promise(() => {}));

    renderSetup();
    await connectTo(SERVER);

    await waitFor(() => expect(nativeMock.oidcLoginStart).toHaveBeenCalledWith(SERVER, "login"));
    expect(screen.queryByLabelText("Username")).toBeNull();
    expect(screen.queryByLabelText("Password")).toBeNull();
    expect(screen.getByText(`${SERVER}/#/login?desktop_state=${STATE}`)).toBeTruthy();
  });

  it("keeps the local library flow available", async () => {
    renderSetup();

    fireEvent.click(screen.getByRole("button", { name: /Local library/ }));

    expect(screen.getByText("Games folder")).toBeTruthy();
    expect(screen.getByText("Install folder")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start the local library" })).toBeTruthy();
    expect(nativeMock.oidcLoginStart).not.toHaveBeenCalled();
  });
});
