import { t } from "@/lib/i18n";
import {
  UNDERSCAN_VALUE,
  UI_SCALE_VALUE,
  type UiScale,
  type Underscan,
} from "@/components/console/shell/use-console-display";

/**
 * Display preview (M5.2): a 16:9 sample whose safe inset follows the chosen
 * overscan and whose type follows the UI scale. It is a preview, not a second
 * layout: the real console applies the same two variables on its root.
 */
export function DisplayPreview({ uiScale, underscan }: { uiScale: UiScale; underscan: Underscan }) {
  const inset = UNDERSCAN_VALUE[underscan];
  const scale = UI_SCALE_VALUE[uiScale];
  return (
    <div
      className="bp-panel relative w-[calc(var(--bp-u)*420)] overflow-hidden"
      data-bp-display-preview="true"
      style={{ aspectRatio: "16 / 9" }}
    >
      <div
        className="absolute inset-0 border border-dashed border-line-2/60"
        style={{ inset: `${inset}%` }}
        aria-hidden="true"
      />
      <div
        className="absolute inset-0 grid place-items-center"
        style={{ inset: `${inset}%` }}
      >
        <div style={{ fontSize: `${Math.round(14 * scale)}px` }} className="text-center leading-tight">
          <p className="font-semibold text-ink">{t("Safe area")}</p>
          <p className="text-ink-3">
            {uiScale === "standard" ? "100%" : `${Math.round(scale * 100)}%`} ·{" "}
            {UNDERSCAN_VALUE[underscan]}%
          </p>
        </div>
      </div>
    </div>
  );
}
