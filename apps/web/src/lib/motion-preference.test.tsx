// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SettingsProvider, useSettings } from "@/state/settings";
import {
  MOTION_STORAGE_KEY,
  applyMotionAttribute,
  migrateLegacyRoomMotion,
  motionPreference,
  readStoredMotion,
  sanitizeMotionMode,
  writeStoredMotion,
  type MotionMode,
} from "./motion-preference";
import { useMotionPreference } from "./use-motion-preference";

afterEach(cleanup);

let systemReduce = false;

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? systemReduce : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
});

beforeEach(() => {
  systemReduce = false;
  localStorage.clear();
  document.documentElement.dataset.motion = "";
});

function Probe() {
  const pref = useMotionPreference();
  const { setMotion } = useSettings();
  return (
    <div>
      <span data-testid="mode">{pref.mode}</span>
      <span data-testid="reduce">{String(pref.reduce)}</span>
      <span data-testid="none">{String(pref.none)}</span>
      <span data-testid="system">{String(pref.systemReduce)}</span>
      <button type="button" onClick={() => setMotion("calm")}>
        calm
      </button>
      <button type="button" onClick={() => setMotion("off")}>
        off
      </button>
    </div>
  );
}

function renderProbe() {
  render(
    <SettingsProvider>
      <Probe />
    </SettingsProvider>,
  );
}

describe("motion preference matrix", () => {
  it("never lets the OS reduce the mode, and reports it separately", () => {
    const modes: MotionMode[] = ["full", "calm", "off"];
    for (const mode of modes) {
      const calmOs = motionPreference(mode, false);
      const reducedOs = motionPreference(mode, true);
      expect(reducedOs.mode).toBe(mode);
      expect(reducedOs.reduce).toBe(calmOs.reduce);
      expect(reducedOs.none).toBe(calmOs.none);
      expect(reducedOs.systemReduce).toBe(true);
    }
  });

  it("maps full, calm and off to reduce and none", () => {
    expect(motionPreference("full", false)).toEqual({
      mode: "full",
      reduce: false,
      none: false,
      systemReduce: false,
    });
    expect(motionPreference("calm", false)).toEqual({
      mode: "calm",
      reduce: true,
      none: false,
      systemReduce: false,
    });
    expect(motionPreference("off", false)).toEqual({
      mode: "off",
      reduce: true,
      none: true,
      systemReduce: false,
    });
  });
});

describe("motion storage", () => {
  it("defaults to full and survives invalid values", () => {
    expect(sanitizeMotionMode(null)).toBe("full");
    expect(sanitizeMotionMode("instant")).toBe("full");
    expect(sanitizeMotionMode("calm")).toBe("calm");
    expect(readStoredMotion(null)).toBe("full");
    const memory = {
      value: null as string | null,
      getItem() {
        return this.value;
      },
      setItem(_key: string, next: string) {
        this.value = next;
      },
    };
    expect(readStoredMotion(memory)).toBe("full");
    expect(writeStoredMotion(memory, "off")).toBe("off");
    expect(memory.value).toBe("off");
    expect(readStoredMotion(memory)).toBe("off");
  });

  it("paints data-motion on the document element", () => {
    applyMotionAttribute("calm");
    expect(document.documentElement.dataset.motion).toBe("calm");
    applyMotionAttribute("off");
    expect(document.documentElement.dataset.motion).toBe("off");
    applyMotionAttribute("nope" as MotionMode);
    expect(document.documentElement.dataset.motion).toBe("full");
  });
});

describe("legacy console motion migration", () => {
  const room = (motion: string) =>
    JSON.stringify({ v: 3, room: { room: "night", wall: "artwork", motion } });
  const memory = (initial: Record<string, string> = {}) => {
    const entries = new Map(Object.entries(initial));
    return {
      entries,
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => {
        entries.set(key, value);
      },
    };
  };

  it("does nothing when neither key exists", () => {
    const storage = memory();
    expect(migrateLegacyRoomMotion(storage)).toBeNull();
    expect(storage.getItem(MOTION_STORAGE_KEY)).toBeNull();
  });

  it("copies calm from the room when the global key is absent", () => {
    const storage = memory({ "ludex.console.room": room("calm") });
    expect(migrateLegacyRoomMotion(storage)).toBe("calm");
    expect(storage.getItem(MOTION_STORAGE_KEY)).toBe("calm");
  });

  it("never overwrites an existing global key with off", () => {
    const storage = memory({
      "ludex.console.room": room("off"),
      [MOTION_STORAGE_KEY]: "full",
    });
    expect(migrateLegacyRoomMotion(storage)).toBeNull();
    expect(storage.getItem(MOTION_STORAGE_KEY)).toBe("full");
  });

  it("never overwrites an existing global key with calm", () => {
    const storage = memory({
      "ludex.console.room": room("calm"),
      [MOTION_STORAGE_KEY]: "off",
    });
    expect(migrateLegacyRoomMotion(storage)).toBeNull();
    expect(storage.getItem(MOTION_STORAGE_KEY)).toBe("off");
  });
});

describe("useMotionPreference", () => {
  it("starts full and ignores a system request", async () => {
    systemReduce = true;
    renderProbe();
    expect(screen.getByTestId("mode").textContent).toBe("full");
    expect(screen.getByTestId("reduce").textContent).toBe("false");
    expect(screen.getByTestId("none").textContent).toBe("false");
    await waitFor(() => expect(screen.getByTestId("system").textContent).toBe("true"));
    expect(document.documentElement.dataset.motion).toBe("full");
  });

  it("applies calm and off through the provider and persists them", async () => {
    renderProbe();
    fireEvent.click(screen.getByRole("button", { name: "calm" }));
    expect(screen.getByTestId("mode").textContent).toBe("calm");
    expect(screen.getByTestId("reduce").textContent).toBe("true");
    expect(screen.getByTestId("none").textContent).toBe("false");
    expect(document.documentElement.dataset.motion).toBe("calm");
    expect(localStorage.getItem(MOTION_STORAGE_KEY)).toBe("calm");

    fireEvent.click(screen.getByRole("button", { name: "off" }));
    expect(screen.getByTestId("mode").textContent).toBe("off");
    expect(screen.getByTestId("none").textContent).toBe("true");
    expect(document.documentElement.dataset.motion).toBe("off");
  });

  it("reads a stored mode on mount", () => {
    localStorage.setItem(MOTION_STORAGE_KEY, "calm");
    renderProbe();
    expect(screen.getByTestId("mode").textContent).toBe("calm");
    expect(document.documentElement.dataset.motion).toBe("calm");
  });
});
