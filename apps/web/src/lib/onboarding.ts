/**
 * Onboarding wizard state (#119).
 *
 * The canonical step list lives on the server as an index so a half-finished
 * tour resumes on another device. `admin` is part of the canonical order even
 * for normal accounts, so promoting someone later keeps their position
 * meaningful; the UI simply skips it for non-administrators.
 *
 * The desktop app walks the client flow (server, library, installs, saves,
 * controller, startup); a browser skips the steps it cannot perform. The
 * visibility rule is pure so the step map is testable without a DOM.
 */

export const ONBOARDING_STEP_IDS = [
  "welcome",
  "connect",
  "library",
  "install",
  "saves",
  "controller",
  "startup",
  "admin",
  "done",
] as const;

export type OnboardingStepId = (typeof ONBOARDING_STEP_IDS)[number];

export const ONBOARDING_LAST_STEP = ONBOARDING_STEP_IDS.length - 1;

/**
 * What the surface in front of the player can do. `desktop` is true in the
 * Tauri app and in the demo build, which compiles the desktop adapters in.
 * `connected` means an authenticated session exists; without one the tour is
 * a recovery path rather than a walk through the library.
 */
export interface OnboardingSurface {
  admin: boolean;
  desktop: boolean;
  connected: boolean;
}

interface StepRule {
  /** Needs a filesystem the browser cannot touch (install folders, startup). */
  desktopOnly?: boolean;
  /** Server administration, not a player's first-run job. */
  adminOnly?: boolean;
}

const STEP_RULES: Record<OnboardingStepId, StepRule> = {
  welcome: {},
  connect: {},
  library: {},
  install: { desktopOnly: true },
  saves: {},
  controller: {},
  startup: { desktopOnly: true },
  admin: { adminOnly: true },
  done: {},
};

const SKIP_KEY = "ludex.onboarding.skipped";
const CARD_KEY = "ludex.onboarding.gettingStartedDismissed";
const PROMPT_KEY = "ludex.onboarding.promptDismissed";

export const OPEN_ONBOARDING_EVENT = "ludex:onboarding:open";

export function clampOnboardingStep(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(ONBOARDING_LAST_STEP, Math.max(0, Math.trunc(value)));
}

/**
 * Canonical indices visible to this surface, in order. A signed-out surface
 * keeps the welcome, the connection and the exit: the other steps would be
 * dead ends without a server.
 */
export function visibleOnboardingSteps(surface: OnboardingSurface): number[] {
  return ONBOARDING_STEP_IDS.map((id, index) => ({ id, index }))
    .filter(({ id }) => {
      if (!surface.connected) return id === "welcome" || id === "connect" || id === "done";
      const rule = STEP_RULES[id];
      if (rule.desktopOnly && !surface.desktop) return false;
      if (rule.adminOnly && !surface.admin) return false;
      return true;
    })
    .map(({ index }) => index);
}

/** Closest visible step at or before `value` (never past it). */
export function nearestVisibleOnboardingStep(value: number, surface: OnboardingSurface): number {
  const visible = visibleOnboardingSteps(surface);
  let best = visible[0];
  for (const index of visible) {
    if (index <= clampOnboardingStep(value)) best = index;
  }
  return best;
}

/* ------------------------------ session skip ----------------------------- */

/** "Skip for now" is per account and browser session; the server flag is untouched. */
export function hasSkippedOnboarding(userId: number): boolean {
  try {
    return sessionStorage.getItem(SKIP_KEY) === String(userId);
  } catch {
    return false;
  }
}

export function markOnboardingSkipped(userId: number): void {
  try {
    sessionStorage.setItem(SKIP_KEY, String(userId));
  } catch {
    /* session-only preference is unavailable; close for this mount anyway */
  }
}

export function clearOnboardingSkip(): void {
  try {
    sessionStorage.removeItem(SKIP_KEY);
  } catch {
    /* nothing to clear */
  }
}

/* --------------------------- getting-started card ------------------------ */

export function gettingStartedDismissed(): boolean {
  try {
    return localStorage.getItem(CARD_KEY) === "1";
  } catch {
    return false;
  }
}

export function dismissGettingStarted(): void {
  try {
    localStorage.setItem(CARD_KEY, "1");
  } catch {
    /* local preference only */
  }
}

export function restoreGettingStarted(): void {
  try {
    localStorage.removeItem(CARD_KEY);
  } catch {
    /* nothing to restore */
  }
}

/* --------------------------- first-run prompt ---------------------------- */

/**
 * The desktop home shows a one-line tour invitation instead of covering the
 * app with the wizard. Dismissing it is a device preference, keyed by account,
 * so a second account on the same computer still gets its own invitation.
 */
export function firstRunPromptDismissed(userId: number): boolean {
  try {
    return localStorage.getItem(PROMPT_KEY) === String(userId);
  } catch {
    return false;
  }
}

export function dismissFirstRunPrompt(userId: number): void {
  try {
    localStorage.setItem(PROMPT_KEY, String(userId));
  } catch {
    /* local preference only */
  }
}

/* --------------------------- wizard open bus ----------------------------- */

let wizardActive = false;
const wizardListeners = new Set<() => void>();

export function setWizardActive(open: boolean): void {
  if (wizardActive === open) return;
  wizardActive = open;
  for (const listener of wizardListeners) listener();
}

export function subscribeWizard(listener: () => void): () => void {
  wizardListeners.add(listener);
  return () => wizardListeners.delete(listener);
}

export function isWizardActive(): boolean {
  return wizardActive;
}

/** Opens the wizard from Settings or the first-run prompt. */
export function openOnboarding(options: { restart?: boolean } = {}): void {
  window.dispatchEvent(new CustomEvent(OPEN_ONBOARDING_EVENT, { detail: options }));
}
