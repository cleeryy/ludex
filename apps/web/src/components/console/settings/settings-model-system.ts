import { t } from "@/lib/i18n";
import type { SettingsRow } from "@/components/big-picture/settings-app";
import { layoutDescription, layoutLabel } from "@/components/big-picture/labels";
import type { SettingsContext } from "./settings-model";

/**
 * The second half of the Settings table (M5.2): Library, Home, Downloads and
 * System. Split from `settings-model` so each file stays under the repo's
 * 400-line ceiling; the row shape and the context live in one place.
 */

const DESKTOP_ONLY = () => t("Available in the desktop app.");

function graphicsValue(mode: "auto" | "compatible" | undefined): string {
  return mode === "compatible" ? t("Compatible") : t("Auto");
}

export function buildSystemRows(section: string, ctx: SettingsContext): SettingsRow[] {
  if (section === "library") {
    return [
      {
        id: "hidden-games",
        label: t("Hidden games"),
        detail: t("Hidden games stay out of every shelf until you bring them back."),
        value: ctx.hiddenCount === 0 ? t("None") : String(ctx.hiddenCount),
        kind: "action",
        disabled: ctx.hiddenCount === 0,
        reason: t("Nothing is hidden."),
      },
      {
        id: "rescan",
        label: t("Rescan library"),
        detail: t("Looks for new games in the watched folders."),
        value: t("Scan"),
        kind: "action",
      },
    ];
  }

  if (section === "home") {
    return [
      {
        id: "layout",
        label: t("Home layout"),
        detail: layoutDescription(ctx.layout),
        value: layoutLabel(ctx.layout),
        kind: "choice",
      },
    ];
  }

  if (section === "downloads") {
    const policy = ctx.desktop?.downloadPolicy ?? "automatic";
    const policyLabel =
      policy === "stream" ? t("Stream") : policy === "classic" ? t("Archive") : t("Automatic");
    return [
      {
        id: "download-policy",
        label: t("Download method"),
        detail: t("Automatic picks the fastest path, Stream sends files as they arrive, Archive stores the ZIP first."),
        value: policyLabel,
        kind: "choice",
        disabled: !ctx.desktopAvailable,
        reason: DESKTOP_ONLY(),
      },
      {
        id: "keep-archives",
        label: t("Keep archives"),
        detail: t("Keeps the downloaded ZIP after a successful install."),
        value: ctx.desktop?.keepArchives ? t("On") : t("Off"),
        kind: "toggle",
        disabled: !ctx.desktopAvailable,
        reason: DESKTOP_ONLY(),
      },
      {
        id: "download-concurrency",
        label: t("Parallel downloads"),
        detail: t("How many installs this computer runs at once."),
        value: String(ctx.desktop?.downloadConcurrency ?? 2),
        kind: "choice",
        disabled: !ctx.desktopAvailable,
        reason: DESKTOP_ONLY(),
      },
    ];
  }

  return [
    {
      id: "graphics-mode",
      label: t("Graphics rendering"),
      detail: t("Try this if the picture stays black or stutters. Requires a restart."),
      value: graphicsValue(ctx.desktop?.graphicsMode),
      kind: "choice",
      disabled: !ctx.desktopAvailable,
      reason: DESKTOP_ONLY(),
    },
  ];
}
