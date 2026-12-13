// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const approve = vi.hoisted(() => vi.fn(async (_code: string) => ({ expiresAt: "2099-01-01T00:00:00Z" })));

vi.mock("@/lib/api", () => ({
  api: { approveDevicePairing: approve },
}));

import { PairScreen } from "./pair";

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
});

afterEach(() => {
  cleanup();
  approve.mockClear();
});

describe("pair screen (M6-B.3)", () => {
  it("approves a 6-character code and confirms", async () => {
    render(<PairScreen />);
    const input = screen.getByLabelText("Pairing code") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "abc234" } });
    expect(input.value).toBe("ABC234");
    fireEvent.click(screen.getByRole("button", { name: "Pair device" }));
    await waitFor(() => expect(approve).toHaveBeenCalledWith("ABC234"));
    expect(screen.getByText("Device paired. You can go back to the console.")).toBeTruthy();
  });

  it("rejects a short code without calling the API", async () => {
    render(<PairScreen />);
    fireEvent.change(screen.getByLabelText("Pairing code"), { target: { value: "AB1" } });
    fireEvent.click(screen.getByRole("button", { name: "Pair device" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("6-character code"),
    );
    expect(approve).not.toHaveBeenCalled();
  });
});
