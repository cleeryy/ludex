import { ArtPlate } from "@/components/art/cover";
import { t } from "@/lib/i18n";
import type { LaunchTarget } from "../core/context";
import { Spinner } from "../ui/controls";
import { FocusScope } from "../ui/scope";

export { LAUNCH_MIN_HOLD_MS } from "./launch-watch";

/** Past this the plate stops pretending and says the launch is slow. */
export const LAUNCH_CEILING_MS = 8_000;
/** How long a failure stays on screen before it dismisses itself. */
export const LAUNCH_FAIL_HOLD_MS = 6_000;

/**
 * - `launching`: the launch command is still working;
 * - `starting`: the process exists and the plate waits for the game to show;
 * - `slow`: either of those took too long, and B may dismiss the plate;
 * - `failed`: the game did not start.
 */
export type LaunchStatus = "launching" | "starting" | "slow" | "failed";

export interface LaunchState {
  game: LaunchTarget;
  status: LaunchStatus;
  detail: string | null;
}

/** Only a launch that has given up can be dismissed with B. */
export function launchCanDismiss(status: LaunchStatus): boolean {
  return status === "slow" || status === "failed";
}

export function launchHeadline(status: LaunchStatus, title: string): string {
  if (status === "failed") return t("{title} did not start", { title });
  if (status === "slow") return t("Still starting {title}…", { title });
  return t("Starting {title}", { title });
}

/**
 * The launch handoff: the game's key art takes the whole screen the instant A
 * is pressed and stays until the game's own window is in front, so the player
 * never sees the Console again between the press and the game. It owns the pad
 * while it is up; nothing underneath can be pressed twice.
 */
export function LaunchPlate({ state, onDismiss }: { state: LaunchState; onDismiss: () => void }) {
  const { game, status, detail } = state;
  const dismissable = launchCanDismiss(status);
  return (
    <FocusScope
      id="launch"
      className="cx-launch"
      role="alert"
      onBack={dismissable ? onDismiss : null}
      backLabel={t("Dismiss")}
      confirmLabel={null}
    >
      <div className="cx-launch-art" aria-hidden="true">
        <ArtPlate title={game.title} artUrl={game.backgroundUrl ?? game.coverUrl ?? null} fallbackUrls={[game.coverUrl]} className="cx-launch-plate" />
      </div>
      <div className="cx-launch-scrim" aria-hidden="true" />
      <div className="cx-launch-copy" data-status={status} data-testid="launch-plate">
        <div className="cx-launch-cover" aria-hidden="true">
          <ArtPlate title={game.title} artUrl={game.coverUrl ?? null} fallbackUrls={[game.backgroundUrl]} className="cx-launch-plate" />
        </div>
        <div>
          <h1 className="cx-launch-title">{launchHeadline(status, game.title)}</h1>
          {status === "failed" && detail && <p className="cx-launch-detail">{detail}</p>}
          {status === "slow" && <p className="cx-launch-detail">{t("The game is taking longer than usual to open.")}</p>}
          {status === "launching" && <Spinner label={t("Starting")} />}
          {status === "starting" && <Spinner label={t("Waiting for the game to appear")} />}
        </div>
      </div>
    </FocusScope>
  );
}
