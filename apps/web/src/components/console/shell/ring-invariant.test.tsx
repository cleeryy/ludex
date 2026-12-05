// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsApp, type SettingsRow } from "@/components/big-picture/settings-app";
import { PowerApp } from "@/components/big-picture/power-app";
import { powerActions } from "@/components/big-picture/power";

/* --------------------------------------------------------------------------
   M2.1/M2.2: one ring per active scope.

   The ring is `[data-focused="true"]`, written from React state. These tests
   pin the two row scopes that a sheet or a confirmation can cover: exactly one
   ring while the scope owns focus, none while another surface does.
   -------------------------------------------------------------------------- */

afterEach(cleanup);

const rows: SettingsRow[] = [
  { id: "a", label: "Account", kind: "action" },
  { id: "b", label: "Appearance", kind: "action" },
  { id: "c", label: "Language", kind: "action" },
];

function renderSettings(active: number, focused = true) {
  return render(
    <SettingsApp
      section="language"
      rows={rows}
      active={active}
      accountName="admin"
      serverLabel="Ludex"
      version="0.6.2"
      padLabel="Xbox"
      reduceMotion={false}
      instant={false}
      focused={focused}
      onSelectSection={vi.fn()}
      onHighlight={vi.fn()}
      onActivate={vi.fn()}
    />,
  );
}

const rings = () => document.querySelectorAll('[data-focused="true"]');

describe("one ring per scope", () => {
  it("draws exactly one ring on the active settings row", () => {
    const { container } = renderSettings(1);
    expect(rings()).toHaveLength(1);
    const active = container.querySelector('[data-system-active="true"]');
    expect(active?.getAttribute("data-focused")).toBe("true");
  });

  it("draws no ring while a dialog above owns focus", () => {
    renderSettings(1, false);
    expect(rings()).toHaveLength(0);
  });

  it("moves the ring with the active row instead of adding a second one", () => {
    const { rerender } = renderSettings(0);
    expect(rings()).toHaveLength(1);
    rerender(
      <SettingsApp
        section="language"
        rows={rows}
        active={2}
        accountName="admin"
        serverLabel="Ludex"
        version="0.6.2"
        padLabel="Xbox"
        reduceMotion={false}
        instant={false}
        focused
        onSelectSection={vi.fn()}
        onHighlight={vi.fn()}
        onActivate={vi.fn()}
      />,
    );
    expect(rings()).toHaveLength(1);
    expect(document.querySelectorAll('[data-focused="true"]')[0]).toBe(
      document.querySelector('[data-system-active="true"]'),
    );
  });

  it("draws exactly one ring on the active power row, none while confirming", () => {
    const actions = powerActions({
      console: false,
      native: false,
      gameTitle: null,
      activeInstalls: 0,
      sleep: null,
    });
    const { rerender } = render(
      <PowerApp actions={actions} active={0} onHighlight={vi.fn()} onChoose={vi.fn()} />,
    );
    expect(rings()).toHaveLength(1);
    rerender(
      <PowerApp
        actions={actions}
        active={0}
        focused={false}
        onHighlight={vi.fn()}
        onChoose={vi.fn()}
      />,
    );
    expect(rings()).toHaveLength(0);
  });
});
