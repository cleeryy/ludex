// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Shared desktop browser handoff (#157).
 *
 * The wizard and the native login screen both open a server page (login or
 * setup) through `oidc_login_start`, poll the claim endpoint and redeem the
 * code through the exchange. Every reopened URL must keep `desktop_state`.
 */

const nativeMock = vi.hoisted(() => ({
  oidcLoginStart: vi.fn(),
  oidcLoginPoll: vi.fn(),
  oidcLoginCancel: vi.fn(async () => undefined),
}));

vi.mock("@/lib/native", () => ({
  isNative: () => true,
  native: nativeMock,
}));

const authMock = vi.hoisted(() => ({
  signInWithOidc: vi.fn(async () => undefined),
}));

vi.mock("@/state/auth", () => ({
  useAuth: () => authMock,
}));

vi.mock("@/lib/i18n", () => ({
  t: (key: string) => key,
}));

import { fallbackWebLoginUrl, useBrowserHandoff, withDesktopState } from "./browser-handoff";

const STATE = "A".repeat(43);
const SERVER = "http://10.0.0.5:8080";

function Harness({
  onDone,
  page = "setup",
  autoStart = true,
}: {
  onDone: () => void;
  page?: "login" | "setup";
  autoStart?: boolean;
}) {
  const handoff = useBrowserHandoff({
    serverUrl: SERVER,
    page,
    autoStart,
    fallbackError: "fallback",
    onDone,
  });
  return (
    <div>
      <output data-testid="phase">{handoff.phase}</output>
      <output data-testid="url">{handoff.handoffUrl ?? ""}</output>
      <output data-testid="plain">{handoff.webLoginUrl ?? ""}</output>
      <output data-testid="message">{handoff.message ?? ""}</output>
      <button type="button" onClick={() => void handoff.start()}>
        start
      </button>
      <button type="button" onClick={handoff.cancel}>
        cancel
      </button>
    </div>
  );
}

beforeEach(() => {
  nativeMock.oidcLoginStart.mockReset();
  nativeMock.oidcLoginPoll.mockReset();
  nativeMock.oidcLoginCancel.mockClear();
  authMock.signInWithOidc.mockClear();
});

afterEach(cleanup);

describe("browser handoff URLs", () => {
  it("appends desktop_state to the server page", () => {
    expect(withDesktopState(`${SERVER}/#/login`, STATE)).toBe(
      `${SERVER}/#/login?desktop_state=${STATE}`,
    );
    expect(withDesktopState(`${SERVER}/#/setup`, STATE)).toBe(
      `${SERVER}/#/setup?desktop_state=${STATE}`,
    );
    expect(withDesktopState(`${SERVER}/#/login?foo=1`, "abc")).toBe(
      `${SERVER}/#/login?foo=1&desktop_state=abc`,
    );
  });

  it("falls back to the requested page when no URL came back", () => {
    expect(fallbackWebLoginUrl(SERVER, "setup")).toBe(`${SERVER}/#/setup`);
    expect(fallbackWebLoginUrl(`${SERVER}/`, "login")).toBe(`${SERVER}/#/login`);
    expect(fallbackWebLoginUrl("", "login")).toBeNull();
    expect(fallbackWebLoginUrl(null, "setup")).toBeNull();
  });
});

describe("useBrowserHandoff", () => {
  it("starts the setup page, keeps desktop_state and redeems the returned code", async () => {
    nativeMock.oidcLoginStart.mockResolvedValue({
      sessionId: STATE,
      webLoginUrl: `${SERVER}/#/setup`,
      expiresAt: "2026-12-21T10:05:00Z",
    });
    nativeMock.oidcLoginPoll.mockResolvedValue({
      status: "claimed",
      code: "one-time-code",
      message: null,
    });
    const onDone = vi.fn();

    render(<Harness onDone={onDone} page="setup" />);

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(nativeMock.oidcLoginStart).toHaveBeenCalledWith(SERVER, "setup");
    expect(authMock.signInWithOidc).toHaveBeenCalledWith("one-time-code");
    expect(screen.getByTestId("url").textContent).toBe(`${SERVER}/#/setup?desktop_state=${STATE}`);
  });

  it("cancels the pending poll and can start a fresh attempt", async () => {
    nativeMock.oidcLoginStart.mockResolvedValue({
      sessionId: STATE,
      webLoginUrl: `${SERVER}/#/login`,
      expiresAt: "2026-12-21T10:05:00Z",
    });
    nativeMock.oidcLoginPoll.mockImplementation(() => new Promise(() => {}));
    const onDone = vi.fn();

    render(<Harness onDone={onDone} page="login" />);

    await waitFor(() => expect(screen.getByTestId("phase").textContent).toBe("waiting"));
    expect(screen.getByTestId("url").textContent).toContain(`desktop_state=${STATE}`);

    fireEvent.click(screen.getByRole("button", { name: "cancel" }));

    await waitFor(() => expect(screen.getByTestId("phase").textContent).toBe("idle"));
    expect(nativeMock.oidcLoginCancel).toHaveBeenCalledWith(STATE);
    expect(screen.getByTestId("url").textContent).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "start" }));

    await waitFor(() => expect(nativeMock.oidcLoginStart).toHaveBeenCalledTimes(2));
    expect(nativeMock.oidcLoginStart).toHaveBeenLastCalledWith(SERVER, "login");
  });

  it("keeps the fallback page URL and message when the browser cannot open", async () => {
    nativeMock.oidcLoginStart.mockRejectedValue(new Error("Could not open your browser"));
    const onDone = vi.fn();

    render(<Harness onDone={onDone} page="setup" />);

    await waitFor(() => expect(screen.getByTestId("phase").textContent).toBe("error"));
    expect(screen.getByTestId("message").textContent).toBe("Could not open your browser");
    expect(screen.getByTestId("plain").textContent).toBe(`${SERVER}/#/setup`);
    expect(onDone).not.toHaveBeenCalled();
  });
});
