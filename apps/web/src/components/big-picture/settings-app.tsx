import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { Kbd } from "@/components/ui/controls";
import { SETTINGS_SECTIONS, type SettingsSectionId } from "./system-zones";

/* --------------------------------------------------------------------------
   Settings inside the shell (#196, #268, M5.2).

   A 440u rail and one 1000u pane. The rail is the only place that changes the
   section (LB/RB, the triggers, or a pointer); Left/Right inside a row always
   changes that row's value, which was the classic console trap. Every row is
   one focus stop and the value sits next to its label — never a second column
   at the far edge, never a separate dead stop.

   Cabinet: no eyebrow, no uppercase mono label, no second material branch. The
   title is 34u, a row label 28u, its detail 24u. Changes apply on the frame of
   the press — there is no Apply button anywhere in this surface.
   -------------------------------------------------------------------------- */

export const SETTINGS_SECTION_META: Record<
  SettingsSectionId,
  { label: () => string; description: () => string }
> = {
  general: {
    label: () => t("General"),
    description: () => t("Language and how this device relates to your account."),
  },
  display: {
    label: () => t("Display"),
    description: () => t("Scale, safe area and motion for this screen."),
  },
  audio: {
    label: () => t("Audio"),
    description: () => t("Output device, volume and interface sounds on this device."),
  },
  controllers: {
    label: () => t("Controller"),
    description: () => t("Pad setup, vibration and the pulse on this device."),
  },
  library: {
    label: () => t("Library"),
    description: () => t("Rescan the shelf and bring hidden games back."),
  },
  home: {
    label: () => t("Home"),
    description: () => t("How the home screen lays out the shelf on this screen."),
  },
  downloads: {
    label: () => t("Downloads"),
    description: () => t("How this computer fetches, keeps and unpacks installs."),
  },
  system: {
    label: () => t("System"),
    description: () => t("The machine, the renderer and the only About facts in the console."),
  },
};

export type SettingsRowKind = "choice" | "toggle" | "action";

export interface SettingsRow {
  id: string;
  label: string;
  detail?: string;
  /** Current value, announced with the label by the row button. */
  value?: string;
  kind: SettingsRowKind;
  disabled?: boolean;
  reason?: string;
}

export function SettingsApp({
  section,
  rows,
  active,
  preview,
  about,
  focused = true,
  onSelectSection,
  onHighlight,
  onActivate,
}: {
  section: SettingsSectionId;
  rows: readonly SettingsRow[];
  active: number;
  /** Live preview above the rows (Display: scale and safe area). */
  preview?: ReactNode;
  /** The About panel, System only: version, server and paths live here. */
  about?: ReactNode;
  /** The Settings app owns the one ring; a dialog above it moves it away. */
  focused?: boolean;
  onSelectSection: (section: SettingsSectionId) => void;
  onHighlight: (index: number) => void;
  onActivate: (index: number) => void;
}) {
  const meta = SETTINGS_SECTION_META[section];
  const current = rows[Math.min(Math.max(active, 0), Math.max(rows.length - 1, 0))];

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-label={t("Settings")}>
      <div className="flex min-h-0 flex-1 gap-[calc(var(--bp-u)*32)] px-[var(--bp-safe-x)] pb-[var(--bp-safe-y)] pt-4 sm:pt-5">
        <nav
          aria-label={t("Settings")}
          className="flex w-[calc(var(--bp-u)*440)] shrink-0 flex-col gap-1"
        >
          <h1 className="mb-3 text-bp-title font-semibold leading-[1.05] tracking-[-0.02em] text-ink">
            {t("Settings")}
          </h1>
          {SETTINGS_SECTIONS.map((id) => {
            const rail = SETTINGS_SECTION_META[id];
            const selected = id === section;
            return (
              <button
                key={id}
                type="button"
                tabIndex={-1}
                aria-current={selected ? "true" : undefined}
                data-bp-settings-rail={id}
                data-bp-tab-active={selected ? "true" : undefined}
                onClick={() => onSelectSection(id)}
                className={cn(
                  "bp-row flex min-h-[calc(var(--bp-u)*56)] w-full items-center px-4 text-start text-bp-body",
                  selected ? "bg-surface-2 text-ink" : "text-ink-3 hover:text-ink-2",
                )}
              >
                {rail.label()}
              </button>
            );
          })}
          <span className="mt-auto hidden items-center gap-2 pt-4 text-bp-meta text-ink-3 md:flex">
            <Kbd>LB</Kbd>
            <Kbd>RB</Kbd>
            {t("Tabs")}
          </span>
        </nav>

        <div className="flex min-h-0 min-w-0 max-w-[calc(var(--bp-u)*1000)] flex-1 flex-col">
          <p className="shrink-0 text-bp-meta leading-relaxed text-ink-2">{meta.description()}</p>
          {preview && (
            <div className="mt-3 shrink-0" data-bp-preview="true">
              {preview}
            </div>
          )}
          <div
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1"
            data-bp-scroll-body="true"
          >
            <div key={section} className="bp-settings-fade">
              {rows.length === 0 ? (
                <p className="px-1 py-8 text-bp-body text-ink-3">{t("Unavailable")}</p>
              ) : (
                <ul>
                  {rows.map((row, index) => {
                    const selected = row === current;
                    const disabled = row.disabled === true;
                    return (
                      <li key={row.id}>
                        <button
                          type="button"
                          data-system-active={selected ? "true" : undefined}
                          data-focused={focused && selected ? "true" : undefined}
                          data-gamepad-target="true"
                          data-bp-settings-row="true"
                          aria-current={selected ? "true" : undefined}
                          aria-disabled={disabled ? "true" : undefined}
                          aria-label={row.value ? `${row.label}: ${row.value}` : row.label}
                          onPointerEnter={() => onHighlight(index)}
                          onClick={() => onActivate(index)}
                          className={cn(
                            "bp-row relative mb-1 flex min-h-[calc(var(--bp-u)*64)] w-full items-center gap-4 px-3 py-2.5 text-start",
                            selected && "bg-surface-2",
                            disabled && "opacity-55",
                          )}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="flex min-w-0 items-center gap-3">
                              <span className="truncate text-bp-body font-medium text-ink">
                                {row.label}
                              </span>
                              {row.kind === "choice" && (
                                <span className="bp-panel flex shrink-0 items-center gap-2 px-3 py-1 text-bp-meta text-ink-2">
                                  <span className="text-ink-3" aria-hidden="true">
                                    ‹
                                  </span>
                                  <span className="min-w-[7ch] max-w-[22ch] truncate text-center">
                                    {row.value}
                                  </span>
                                  <span className="text-ink-3" aria-hidden="true">
                                    ›
                                  </span>
                                </span>
                              )}
                              {row.kind === "toggle" && (
                                <span
                                  className={cn(
                                    "inline-flex shrink-0 items-center gap-2 rounded-[var(--bp-radius-pill)] border px-3 py-1 text-bp-meta",
                                    row.value === t("On")
                                      ? "border-signal text-ink"
                                      : "border-line text-ink-3",
                                  )}
                                >
                                  {row.value === t("On") && (
                                    <span className="bp-dot" aria-hidden="true" />
                                  )}
                                  {row.value}
                                </span>
                              )}
                              {row.kind === "action" && (
                                <span className="shrink-0 text-bp-meta text-ink-3">
                                  {row.value ?? t("Change")}
                                </span>
                              )}
                            </span>
                            <span className="mt-1 block truncate text-bp-meta leading-relaxed text-ink-3">
                              {disabled && row.reason ? row.reason : row.detail}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {section === "system" && about && (
                <div className="mt-4 border-t border-line pt-3" data-bp-settings-about="true">
                  {about}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
