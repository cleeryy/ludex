import { useEffect, useRef, useState } from "react";
import type { ControllerProfile } from "@/lib/types";
import { presetProfile } from "@/lib/controller-profiles";
import type { CueId } from "@/lib/ui-sound-specs";
import {
  applyGamepadFocus,
  collectRepeatActions,
  createRepeatTracker,
  cueHapticPulses,
  hapticPattern,
  activateFocusedControl,
  hasBlockingModal,
  hasModalDialog,
  moveModalFocus,
  type ModalHost,
  parseGamepadDebugFlag,
  readPadPresses,
  resetRepeatTracker,
  restoreGamepadFocus,
  sanitizeHapticsStrength,
  scaleHapticPattern,
  selectActivePad,
  padHasInput,
  type ActionSource,
  type GamepadAction,
  type HapticsStrength,
  type PadActivity,
  type PadLike,
  type PadPress,
  type PadSelection,
} from "@/lib/gamepad-core";
import { connectedPads, nativePadWithheld, startNativePads } from "@/lib/native-pad";

/**
 * Gamepad navigation for the library and Big Picture (#137).
 *
 * One polling loop per mounted screen reads the most recently active pad
 * (sticky while it stays connected, newest `timestamp` wins otherwise). The
 * logical actions come from the active [`ControllerProfile`] (#51): deadzone,
 * sensitivity, curve, inversion, remapping and trigger threshold are applied
 * in `controller-profiles.ts`, so a remapped pad behaves the same everywhere.
 * Without a stored profile the Xbox preset is used:
 *
 * | Input | Action |
 * |---|---|
 * | D-pad / left stick | `left` `right` `up` `down` |
 * | A (0) | `confirm` |
 * | B (1) | `back` |
 * | X (2) | `menu` |
 * | Y (3) | `downloads` |
 * | LB / RB (4/5) | `prevTab` / `nextTab` |
 *
 * The handler also receives the physical {@link ActionSource} behind the action
 * (#138): Big Picture tells a shoulder from a trigger and X from Start/Guide
 * without changing the logical action set. Directions repeat after a short
 * delay; face and shoulder buttons fire once per press. Optional haptics play a
 * `dual-rumble` pattern for each accepted input, gated on the profile's
 * `vibration` flag, the `haptics` option and a supporting `vibrationActuator`;
 * otherwise they are a silent no-op. Input is ignored while a real modal dialog
 * is open and focus is returned to the gamepad target when it closes. Polling is
 * rAF-based, starts and stops with the route and the page visibility, and
 * re-scans on focus and on hot-plug events, which is what Windows/WebView2 needs
 * when a pad only reports itself after its first button press.
 *
 * Screens that speak in cues (#198) pass `cueHaptics` and call the returned
 * `pulse(cue)` after each command: the pattern then follows the sound instead of
 * the logical action, `hapticsStrength` scales it, and a keyboard or mouse press
 * never rumbles because it never calls `pulse`. The 120 ms throttle and the
 * actuator checks are the same in both modes.
 *
 * Add `?gamepadDebug=1` to the route to get an overlay with the pad id,
 * mapping, axes/buttons, resolved profile and the last action; the same flag
 * turns on `console.debug` lines.
 */

export type { ActionSource, GamepadAction } from "@/lib/gamepad-core";

export interface GamepadDebugInfo {
  connected: boolean;
  id: string | null;
  index: number | null;
  mapping: string;
  profile: string;
  axes: number[];
  buttons: Array<{ index: number; value: number }>;
  action: GamepadAction | null;
  actionAt: number | null;
  updatedAt: number;
}

export interface GamepadState {
  connected: boolean;
  /** Active controller id, as reported by the Gamepad API. */
  id: string | null;
  index: number | null;
  mapping: string | null;
  /** Only populated when `?gamepadDebug=1` is present. */
  debug: GamepadDebugInfo | null;
}

export interface GamepadOptions {
  enabled?: boolean;
  profile?: ControllerProfile | null;
  /**
   * Re-resolves the profile for the pad that is actually driving the UI
   * (#230). The screen passes the device-aware resolver, so two different pads
   * connected at once each keep their own mapping across a reconnect.
   */
  resolveProfile?: (pad: PadLike | null) => ControllerProfile | null;
  debug?: boolean;
  /** The Big Picture haptics preference; `false` silences every pattern. */
  haptics?: boolean;
  /** Rumble intensity for this device (#198). */
  hapticsStrength?: HapticsStrength;
  /** The screen pulses per cue instead of the built-in per-action rumble. */
  cueHaptics?: boolean;
  /**
   * This loop owns a pad layer (`data-pad-layer`): the layer is exempt from its
   * own block, so the tour can be driven by a controller (#237).
   */
  owner?: boolean;
}

export interface GamepadHandle extends GamepadState {
  /** Plays a cue's pattern on the active pad; keyboard/mouse callers stay silent. */
  pulse: (cue: CueId) => void;
}

/** Reads the flag from the real location, hash routing included. */
export function gamepadDebugEnabled(search?: string | null): boolean {
  if (search !== undefined && search !== null) return parseGamepadDebugFlag(search);
  if (typeof window === "undefined") return false;
  return parseGamepadDebugFlag(`${window.location.search}${window.location.hash}`);
}

/**
 * Plays one cue's pulse train on a pad (#198). A pad without a
 * `vibrationActuator`, a refused effect or a missing strength is a silent
 * no-op; nothing here can throw. The multi-pulse case (`error`) schedules its
 * second pulse with a timer, because each `playEffect` call replaces the
 * previous one.
 */
export function pulsePad(pad: PadLike | null, cue: CueId, strength: HapticsStrength = "standard"): void {
  if (!pad) return;
  const actuator = (pad as unknown as Gamepad).vibrationActuator;
  if (!actuator || typeof actuator.playEffect !== "function") return;
  for (const pulse of cueHapticPulses(cue)) {
    const pattern = scaleHapticPattern(pulse, sanitizeHapticsStrength(strength));
    if (!pattern) continue;
    const play = () => {
      try {
        const result = actuator.playEffect("dual-rumble", pattern) as Promise<unknown> | undefined;
        if (result && typeof result.catch === "function") void result.catch(() => undefined);
      } catch {
        /* a pad that refuses the effect is a silent no-op */
      }
    };
    if (pulse.delayMs > 0) setTimeout(play, pulse.delayMs);
    else play();
  }
}

/** The first connected pad that can actually rumble, for a settings test pulse. */
export function firstRumblePad(): PadLike | null {
  if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return null;
  try {
    const pads = Array.from(navigator.getGamepads() ?? []).filter((pad): pad is Gamepad =>
      Boolean(pad && pad.connected),
    );
    return pads.find((pad) => Boolean((pad as unknown as Gamepad).vibrationActuator)) ?? null;
  } catch {
    return null;
  }
}

export function useGamepad(
  /** `repeated` is true when the action comes from the pad's auto-repeat. */
  onAction: (action: GamepadAction, source: ActionSource | null, repeated?: boolean) => void,
  options: GamepadOptions = {},
): GamepadHandle {
  const enabled = options.enabled ?? true;
  const debug = options.debug ?? gamepadDebugEnabled();
  const [state, setState] = useState<GamepadState>({
    connected: false,
    id: null,
    index: null,
    mapping: null,
    debug: null,
  });
  const handlerRef = useRef(onAction);
  handlerRef.current = onAction;
  const profileRef = useRef<ControllerProfile>(options.profile ?? presetProfile("xbox"));
  if (!options.resolveProfile) profileRef.current = options.profile ?? presetProfile("xbox");
  // A new resolver closure means the device map or the profile choice changed:
  // re-apply it on the next frame, even when the same pad stayed connected.
  const resolveRef = useRef(options.resolveProfile);
  const resolveTickRef = useRef(0);
  if (resolveRef.current !== options.resolveProfile) {
    resolveRef.current = options.resolveProfile;
    resolveTickRef.current += 1;
  }
  const debugRef = useRef(debug);
  debugRef.current = debug;
  const hapticsRef = useRef(options.haptics ?? true);
  hapticsRef.current = options.haptics ?? true;
  const strengthRef = useRef<HapticsStrength>(sanitizeHapticsStrength(options.hapticsStrength));
  strengthRef.current = sanitizeHapticsStrength(options.hapticsStrength);
  const cueHapticsRef = useRef(options.cueHaptics ?? false);
  cueHapticsRef.current = options.cueHaptics ?? false;
  // The single input owner (#267) switches the pad layer with the top scope;
  // the loop stays mounted, so the flag is read per frame instead of captured.
  const ownerRef = useRef(options.owner ?? false);
  ownerRef.current = options.owner ?? false;
  const pulseRef = useRef<(cue: CueId) => void>(() => undefined);

  useEffect(() => {
    if (!enabled) return;
    if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return;
    if (typeof window === "undefined" || typeof document === "undefined") return;

    let frame = 0;
    let running = false;
    let disposed = false;
    let lastDebugAt = 0;
    let lastTraceAt = 0;
    let lastRumbleAt = 0;
    let activePad: PadLike | null = null;
    let modalOpen = false;
    let restoreWasMarked = false;
    let lastAction: GamepadAction | null = null;
    let lastActionAt: number | null = null;
    let currentKey: string | null | undefined = undefined;

    const repeat = createRepeatTracker();
    let selection: PadSelection = { activeIndex: null, connected: [] };
    let activity: PadActivity | null = null;
    let preferredIndex: number | null = null;
    let appliedResolveTick = -1;

    /** Installs the device-aware profile for the pad that just became active. */
    const applyResolvedProfile = (pad: PadLike | null) => {
      const resolver = resolveRef.current;
      if (!resolver) return;
      const next = resolver(pad);
      if (next) profileRef.current = next;
    };

    // The browser's pads with the desktop app's own reading laid over them:
    // a web view can miss the d-pad and the triggers, or the whole pad.
    startNativePads();
    const padsNow = (): PadLike[] => connectedPads();

    const publish = (pad: PadLike | null) => {
      if (disposed) return;
      setState((previous) => {
        const next = {
          connected: Boolean(pad),
          id: pad?.id ?? null,
          index: pad?.index ?? null,
          mapping: pad?.mapping ?? null,
        };
        if (
          previous.connected === next.connected &&
          previous.id === next.id &&
          previous.index === next.index &&
          previous.mapping === next.mapping
        ) {
          return previous;
        }
        return { ...previous, ...next };
      });
    };

    const syncPad = (): PadLike | null => {
      const pads = padsNow();
      const now = performance.now();
      const triggered = pads.find((pad) => padHasInput(pad));
      if (triggered && triggered.index !== activity?.index) {
        activity = { index: triggered.index, at: now };
      }
      if (activity && !pads.some((pad) => pad.index === activity?.index)) activity = null;
      const result = selectActivePad(pads, selection, preferredIndex, activity);
      selection = result.selection;
      const pad = result.pad;
      const key = pad ? `${pad.index}:${pad.id}` : null;
      if (key !== currentKey) {
        currentKey = key;
        resetRepeatTracker(repeat);
        applyResolvedProfile(pad);
        publish(pad);
        if (debugRef.current) {
          console.debug(
            "[gamepad] active pad",
            pad ? { id: pad.id, index: pad.index, mapping: pad.mapping } : null,
          );
        }
      }
      return pad;
    };

    const pressedButtons = (pad: PadLike) => {
      const list: Array<{ index: number; value: number }> = [];
      const count = Math.min(pad.buttons.length, 32);
      for (let index = 0; index < count; index += 1) {
        const button = pad.buttons[index];
        if (!button) continue;
        if (button.pressed || button.value > 0.5) {
          list.push({ index, value: Math.round((button.value ?? 0) * 100) / 100 });
        }
      }
      return list;
    };

    const vibrate = (pad: PadLike, now: number, action: GamepadAction) => {
      // A cue-driven screen owns its own patterns; the action rumble would
      // double the feedback.
      if (cueHapticsRef.current) return;
      const profile = profileRef.current;
      if (!profile.vibration || !hapticsRef.current) return;
      if (now - lastRumbleAt < 120) return;
      const base = hapticPattern(action);
      if (!base) return;
      const pattern = scaleHapticPattern(base, strengthRef.current);
      if (!pattern) return;
      const actuator = (pad as unknown as Gamepad).vibrationActuator;
      if (!actuator || typeof actuator.playEffect !== "function") return;
      lastRumbleAt = now;
      try {
        const result = actuator.playEffect("dual-rumble", pattern) as Promise<unknown> | undefined;
        if (result && typeof result.catch === "function") void result.catch(() => undefined);
      } catch {
        /* a pad that refuses the effect is a silent no-op */
      }
    };

    /**
     * Cue haptics (#198): the screen calls this after executing a command that
     * came from the pad. Same throttle, same actuator checks, same silence on a
     * pad that cannot rumble.
     */
    const pulse = (cue: CueId) => {
      const profile = profileRef.current;
      if (!profile.vibration || !hapticsRef.current) return;
      if (!activePad) return;
      const now = performance.now();
      if (now - lastRumbleAt < 120) return;
      lastRumbleAt = now;
      pulsePad(activePad, cue, strengthRef.current);
    };
    pulseRef.current = pulse;

    const debugFrame = (pad: PadLike | null, now: number) => {
      if (!debugRef.current || now - lastDebugAt < 100) return;
      lastDebugAt = now;
      setState((previous) => ({
        ...previous,
        debug: {
          connected: Boolean(pad),
          id: pad?.id ?? null,
          index: pad?.index ?? null,
          mapping: pad?.mapping ?? "",
          profile: profileRef.current.name,
          axes: pad ? Array.from(pad.axes).map((value) => Math.round(value * 100) / 100) : [],
          buttons: pad ? pressedButtons(pad) : [],
          action: lastAction,
          actionAt: lastActionAt,
          updatedAt: now,
        },
      }));
      if (pad && now - lastTraceAt >= 1_000) {
        lastTraceAt = now;
        console.debug("[gamepad] frame", {
          id: pad.id,
          index: pad.index,
          mapping: pad.mapping,
          profile: profileRef.current.name,
          axes: Array.from(pad.axes).map((value) => Math.round(value * 100) / 100),
          buttons: pressedButtons(pad),
        });
      }
    };

    /**
     * A desktop dialog (install, delete, confirm) is still a 10-foot surface
     * when it is opened from Console: directions walk its focus stops, A
     * presses the focused control, B closes through Escape (#237).
     */
    const walkModal = (presses: readonly PadPress[]) => {
      const surface = document.querySelector<HTMLElement>(
        '[role="dialog"][aria-modal="true"]',
      );
      if (!surface) return;
      for (const press of presses) {
        if (repeat.pressed.has(press.action)) continue;
        const delta =
          press.action === "left" || press.action === "up"
            ? -1
            : press.action === "right" || press.action === "down"
              ? 1
              : 0;
        if (delta) {
          moveModalFocus(surface as unknown as ModalHost, document.activeElement, delta);
          continue;
        }
        if (press.action === "confirm") activateFocusedControl(document.activeElement);
      }
    };

    // A button that is already down when this loop starts was pressed for
    // whatever was on screen before (the tree remounts on a language change,
    // a screen mounts on a press). It must be released before it counts here.
    let primed = false;

    const step = (now: number) => {
      if (disposed) return;
      // Another window has the system focus (a game, the floating overlay):
      // the pad is being used there. Whatever is held when the focus comes
      // back was pressed for that window, so the loop primes again.
      if (nativePadWithheld()) {
        if (primed) resetRepeatTracker(repeat);
        primed = false;
        return;
      }
      const starting = !primed;
      primed = true;
      const pad = syncPad();
      activePad = pad;
      if (appliedResolveTick !== resolveTickRef.current) {
        appliedResolveTick = resolveTickRef.current;
        applyResolvedProfile(pad);
      }
      debugFrame(pad, now);
      if (!pad) {
        modalOpen = false;
        restoreWasMarked = false;
        return;
      }

      // A pad layer (`data-pad-layer`) also blocks the screen behind it, but
      // its own loop owns the input: only a real dialog blocks the owner.
      const modal = ownerRef.current ? hasModalDialog(document) : hasBlockingModal(document);
      if (modal !== modalOpen) {
        modalOpen = modal;
        if (modal) {
          restoreWasMarked = Boolean(
            document.querySelector('[data-gamepad-focus="true"]'),
          );
        } else {
          const restored = restoreGamepadFocus(document, { fallback: restoreWasMarked });
          if (debugRef.current && restored) console.debug("[gamepad] focus restored");
          restoreWasMarked = false;
        }
      }

      const profile = profileRef.current;
      const presses = readPadPresses(profile, pad);
      const pressed = new Set<GamepadAction>(presses.map((press) => press.action));
      const sourceFor = new Map(presses.map((press) => [press.action, press.source]));
      const backEdge = !starting && pressed.has("back") && !repeat.pressed.has("back");
      if (modal && !starting) walkModal(presses);
      // The tracker replaces its held set below; what was held before this
      // frame is what tells a repeat from a first press.
      const held = repeat.pressed;
      const actions = collectRepeatActions(repeat, pressed, now, modal || starting);
      if (modal && backEdge) {
        // A controller-only player opened the dialog with X; B dismisses it the
        // same way Escape would. Nothing else reaches the screen while open.
        document.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            code: "Escape",
            bubbles: true,
            cancelable: true,
          }),
        );
      }
      for (const action of actions) {
        // #220: the direction was already held, so this is the repeat path.
        // The screen lands the focus move instantly instead of re-animating.
        handlerRef.current(action, sourceFor.get(action) ?? null, held.has(action));
        vibrate(pad, now, action);
        lastAction = action;
        lastActionAt = now;
        if (debugRef.current) {
          console.debug("[gamepad] action", {
            action,
            id: pad.id,
            index: pad.index,
            mapping: pad.mapping,
            profile: profile.name,
            axes: Array.from(pad.axes).map((value) => Math.round(value * 100) / 100),
            buttons: pressedButtons(pad),
          });
        }
      }
    };

    const loop = (now: number) => {
      if (!running) return;
      step(now);
      frame = requestAnimationFrame(loop);
    };

    const start = () => {
      if (running || disposed) return;
      running = true;
      frame = requestAnimationFrame(loop);
    };

    const stop = () => {
      running = false;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      resetRepeatTracker(repeat);
    };

    const rescan = () => {
      const pad = syncPad();
      activePad = pad;
      debugFrame(pad, performance.now());
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        stop();
        return;
      }
      rescan();
      start();
    };

    const onConnected = (event: GamepadEvent) => {
      preferredIndex = event.gamepad?.index ?? preferredIndex;
      rescan();
      if (document.visibilityState !== "hidden") start();
    };

    const onDisconnected = () => {
      resetRepeatTracker(repeat);
      rescan();
      if (document.visibilityState !== "hidden") start();
    };

    const clearMarks = () => {
      document
        .querySelectorAll("[data-gamepad-focus]")
        .forEach((element) => element.removeAttribute("data-gamepad-focus"));
    };

    const onGesture = () => {
      // Chromium/WebView2 may only expose pads after a user gesture on the
      // document, so a click or key press is also a cheap opportunity to
      // re-scan.
      rescan();
    };

    // Keep the ring on whatever target actually owns focus (keyboard, mouse or
    // gamepad), so `currentIndex` and the visible ring cannot drift apart.
    const onFocusIn = (event: FocusEvent) => {
      if (selection.activeIndex === null) return;
      const element = event.target as HTMLElement | null;
      const target = element?.closest?.("[data-gamepad-target]") as HTMLElement | null;
      if (!target) return;
      document
        .querySelectorAll("[data-gamepad-focus]")
        .forEach((marked) => marked.removeAttribute("data-gamepad-focus"));
      target.setAttribute("data-gamepad-focus", "true");
    };

    window.addEventListener("gamepadconnected", onConnected);
    window.addEventListener("gamepaddisconnected", onDisconnected);
    window.addEventListener("focus", rescan);
    window.addEventListener("pointerdown", clearMarks);
    window.addEventListener("pointerdown", onGesture);
    window.addEventListener("keydown", onGesture);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("visibilitychange", onVisibility);

    rescan();
    if (document.visibilityState !== "hidden") start();

    return () => {
      disposed = true;
      stop();
      pulseRef.current = () => undefined;
      window.removeEventListener("gamepadconnected", onConnected);
      window.removeEventListener("gamepaddisconnected", onDisconnected);
      window.removeEventListener("focus", rescan);
      window.removeEventListener("pointerdown", clearMarks);
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled]);

  return { ...state, pulse: (cue: CueId) => pulseRef.current(cue) };
}

/**
 * Moves DOM focus through a list of elements and marks the focused element so
 * the ring is visible even when the browser's focus-visible heuristic would
 * hide it (gamepad input is not a keyboard event). `scroll: false` is for
 * rails that already scroll themselves (Big Picture).
 */
export function focusGamepadTarget(
  targets: HTMLElement[],
  index: number,
  smooth: boolean,
  options: { scroll?: boolean } = {},
): boolean {
  if (typeof document !== "undefined") {
    document
      .querySelectorAll("[data-gamepad-focus]")
      .forEach((element) => element.removeAttribute("data-gamepad-focus"));
  }
  return Boolean(applyGamepadFocus(targets, index, { smooth, scroll: options.scroll }));
}
