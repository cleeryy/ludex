import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ComponentPropsWithoutRef,
  type ElementType,
  type ReactNode,
  type Ref,
} from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { uiSound } from "@/lib/ui-sound";
import { useInputScope } from "@/lib/input/input-provider";
import { useToast } from "@/state/toasts";
import type { ActionSource, GamepadAction } from "@/lib/gamepad";
import { useOptionalConsole, useScopeOptions, useScreenActive } from "../core/context";
import {
  FOCUSABLE_SELECTOR,
  currentFocus,
  focusDefault,
  focusElement,
  moveFocus,
  rememberFocus,
  reveal,
  setMoveHandler,
  setTrackPosition,
  trackPosition,
  type MoveHandler,
} from "../core/focus";
import { nextScopeOrder, publishHints, type Hint } from "../core/legend";
import { inputForAction, inputForKey, keyOnSurface, type ConsoleInput, type PadKey } from "../core/pad";
import type { Direction } from "../core/spatial";

/* --------------------------------------------------------------------------
   FocusScope: one navigable surface.

   A scope owns the pad while it is the top active one. It moves the ring
   spatially between its focusables, presses the focused one on A, runs its
   shortcuts for the other buttons and publishes the matching legend. A screen
   and an overlay are both scopes; they differ only in chrome.
   -------------------------------------------------------------------------- */

export interface Shortcut {
  /** Shown in the legend. Omit to keep the shortcut out of it. */
  label?: string;
  run: () => void;
  /** Holding the button repeats the action (page jumps). */
  repeat?: boolean;
}

export type Shortcuts = Partial<Record<Exclude<PadKey, "a" | "b">, Shortcut | null | undefined>>;

export interface FocusScopeProps {
  id: string;
  /** Only an active scope takes input and holds focus. */
  active?: boolean;
  /** B. Defaults to the Console's own back. `null` makes B a no-op. */
  onBack?: (() => void) | null;
  backLabel?: string;
  /** Legend label for A. `null` hides it (nothing here is pressable). */
  confirmLabel?: string | null;
  shortcuts?: Shortcuts;
  /** Fall back to the Console's global shortcuts (tabs, search, power). */
  inheritShortcuts?: boolean;
  /** Extra legend entries, shown first. */
  hints?: readonly Hint[];
  /** Claim a direction before the spatial move. Return true when handled. */
  onMove?: (direction: Direction) => boolean;
  /** Any printable key typed on a physical keyboard (the on-screen keyboard). */
  onType?: (key: string) => boolean;
  className?: string;
  children: ReactNode;
  role?: string;
  "aria-label"?: string;
  "data-testid"?: string;
}

const SHORTCUT_ORDER: readonly Exclude<PadKey, "a" | "b">[] = ["x", "y", "lb", "rb", "lt", "rt", "start"];

export function FocusScope({
  id,
  active = true,
  onBack,
  backLabel,
  confirmLabel,
  shortcuts,
  inheritShortcuts = false,
  hints,
  onMove,
  onType,
  className,
  children,
  ...rest
}: FocusScopeProps) {
  const consoleApi = useOptionalConsole();
  const gateOptions = useScopeOptions();
  const rootRef = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);
  const pointerFocus = useRef(false);
  /** The ring sits on a fallback because the screen's own target was not there yet. */
  const defaulted = useRef(false);
  const order = useRef(0);
  if (order.current === 0) order.current = nextScopeOrder();

  const cue = consoleApi?.cue ?? uiSound.play;

  const handle = (input: ConsoleInput, repeated: boolean) => {
    const root = rootRef.current;
    if (!root) return;
    defaulted.current = false;
    if (input.kind === "move") {
      if (onMove?.(input.direction)) return;
      const before = currentFocus(root);
      const after = moveFocus(root, input.direction);
      if (after && after !== before) cue("move");
      return;
    }
    if (input.key === "a") {
      if (repeated) return;
      const target = currentFocus(root);
      if (!target) {
        focusDefault(root);
        return;
      }
      cue(target.getAttribute("aria-disabled") === "true" ? "error" : "confirm");
      target.click();
      return;
    }
    if (input.key === "b") {
      if (repeated || onBack === null) return;
      cue("closeGroup");
      if (onBack) onBack();
      else consoleApi?.nav.back();
      return;
    }
    const key = keyOnSurface(input.key, shortcuts) as Exclude<PadKey, "a" | "b">;
    const own = shortcuts?.[key];
    if (own) {
      if (repeated && !own.repeat) return;
      own.run();
      return;
    }
    if (!inheritShortcuts || repeated) return;
    consoleApi?.globalShortcut(key)?.();
  };

  const handleRef = useRef(handle);
  handleRef.current = handle;
  const typeRef = useRef(onType);
  typeRef.current = onType;

  const scopeId = `console:${id}`;
  const { activeScope } = useInputScope({
    id: scopeId,
    enabled: active,
    options: consoleApi?.pad.scopeOptions ?? gateOptions,
    // The pad loop auto-repeats directions only: a button is always one event
    // per press, so `repeated` can only ever mean "a held direction".
    onAction: (action: GamepadAction, source: ActionSource | null, repeated?: boolean) => {
      const input = inputForAction(action, source);
      handleRef.current(input, input.kind === "move" && Boolean(repeated));
    },
    onKey: (event) => {
      if (typeRef.current && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (typeRef.current(event.key)) {
          event.preventDefault();
          return true;
        }
      }
      // Backspace edits and Enter may submit what was typed on real keys.
      if (typeRef.current && (event.key === "Backspace" || event.key === "Enter") && typeRef.current(event.key)) {
        event.preventDefault();
        return true;
      }
      const input = inputForKey(event);
      if (!input) return false;
      event.preventDefault();
      handleRef.current(input, event.repeat);
      return true;
    },
  });

  // Focus follows the pad. A scope takes the ring when it becomes the one that
  // receives input, not merely when it mounts: an overlay must not steal focus
  // before the input stack has recorded where the player was, and the screen
  // underneath takes the ring back on the element it remembers when the
  // overlay goes. A fresh screen takes its `data-cx-autofocus`. Content that
  // arrives later (a query settles, a row disappears) is picked up by the
  // observer so the ring is never lost.
  const owns = active && activeScope === scopeId;
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !owns) return;
    const settle = () => {
      const focused = currentFocus(root);
      if (focused) {
        // The scope opened before its content (a query was still loading) and
        // parked the ring on whatever existed. Once the element the screen
        // wants arrives, and the player has not moved yet, hand it the ring.
        if (!defaulted.current) return;
        const wanted = root.querySelector<HTMLElement>("[data-cx-autofocus]");
        if (wanted && wanted !== focused && focusElement(wanted, { instant: true })) defaulted.current = false;
        else if (wanted === focused) defaulted.current = false;
        return;
      }
      const active = root.ownerDocument.activeElement;
      // Text fields outside the focus graph (a search box) keep their caret.
      if (active instanceof HTMLElement && root.contains(active) && active !== root) return;
      const remembered = lastFocus.current;
      if (remembered && root.contains(remembered) && focusElement(remembered, { instant: true })) return;
      if (!focusDefault(root, { instant: true })) return;
      defaulted.current = !currentFocus(root)?.hasAttribute("data-cx-autofocus");
    };
    settle();
    const observer = new MutationObserver(settle);
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "inert"] });
    return () => observer.disconnect();
  }, [owns]);

  const globalSearch = consoleApi ? consoleApi.nav.location.surface !== "search" : false;
  const hasBack = onBack !== null && (Boolean(onBack) || Boolean(consoleApi));
  const published = useMemo<readonly Hint[]>(() => {
    const list: Hint[] = [];
    if (inheritShortcuts && consoleApi) {
      if (!shortcuts?.start) list.push({ keys: ["start"], label: t("Menu") });
      if (!shortcuts?.y && globalSearch) list.push({ keys: ["y"], label: t("Search") });
    }
    list.push(...(hints ?? []));
    for (const key of SHORTCUT_ORDER) {
      const shortcut = shortcuts?.[key];
      if (!shortcut?.label) continue;
      const pair = key === "lb" ? "rb" : key === "lt" ? "rt" : null;
      const twin = pair ? shortcuts?.[pair] : null;
      if (pair && twin?.label === shortcut.label) {
        list.push({ keys: [key, pair], label: shortcut.label });
        continue;
      }
      const lead = key === "rb" ? "lb" : key === "rt" ? "lt" : null;
      if (lead && shortcuts?.[lead]?.label === shortcut.label) continue;
      list.push({ keys: [key], label: shortcut.label });
    }
    if (hasBack) list.push({ keys: ["b"], label: backLabel ?? t("Back") });
    if (confirmLabel !== null) list.push({ keys: ["a"], label: confirmLabel ?? t("Select") });
    return list;
    // Shortcut handlers change every render; the legend only reads labels.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hints, hasBack, backLabel, confirmLabel, legendKey(shortcuts), inheritShortcuts, globalSearch, Boolean(consoleApi)]);

  useEffect(() => {
    if (!active) return;
    const scopeOrder = order.current;
    publishHints(scopeOrder, published);
    return () => publishHints(scopeOrder, null);
  }, [active, published]);

  const onFocus = useCallback((event: React.FocusEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches(FOCUSABLE_SELECTOR)) return;
    lastFocus.current = target;
    rememberFocus(target);
    // A ring given by the pointer must not scroll the track under the pointer.
    if (pointerFocus.current) pointerFocus.current = false;
    else reveal(target);
  }, []);

  // A pointer is a second-class citizen at ten feet, but it must still work:
  // moving it over a control gives that control the ring.
  const onPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.movementX === 0 && event.movementY === 0) return;
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>(FOCUSABLE_SELECTOR) : null;
    if (!target || target === document.activeElement) return;
    try {
      pointerFocus.current = true;
      defaulted.current = false;
      target.focus({ preventScroll: true });
    } catch {
      /* a detached node cannot take focus */
    }
    pointerFocus.current = false;
  }, []);

  return (
    <div
      ref={rootRef}
      data-cx-scope={id}
      data-cx-active={active ? "true" : "false"}
      className={className}
      onFocus={onFocus}
      onPointerMove={onPointerMove}
      {...rest}
    >
      {children}
    </div>
  );
}

function legendKey(shortcuts: Shortcuts | undefined): string {
  if (!shortcuts) return "";
  return SHORTCUT_ORDER.map((key) => `${key}:${shortcuts[key]?.label ?? ""}`).join("|");
}

/* --------------------------------- screens -------------------------------- */

export interface ScreenProps extends Omit<FocusScopeProps, "active" | "inheritShortcuts"> {
  /** Keep the Console's tab bumpers, search and power shortcuts. Default true. */
  inheritShortcuts?: boolean;
}

/** A full-screen surface managed by the Console router. */
export function Screen({ className, inheritShortcuts = true, children, ...props }: ScreenProps) {
  const active = useScreenActive();
  return (
    <FocusScope {...props} active={active} inheritShortcuts={inheritShortcuts} className={cn("cx-screen", className)}>
      {children}
    </FocusScope>
  );
}

export interface OverlayProps extends Omit<FocusScopeProps, "active" | "onBack"> {
  /** B and a click on the scrim. */
  onClose: () => void;
  /** `sheet` slides from the right edge, `dialog` is centred, `full` covers the screen. */
  variant?: "dialog" | "sheet" | "full";
  title?: string;
  panelClassName?: string;
}

/** A surface above the current screen. It owns the pad until it closes. */
export function Overlay({ onClose, variant = "dialog", title, className, panelClassName, children, ...props }: OverlayProps) {
  return (
    <FocusScope
      {...props}
      active
      onBack={onClose}
      role="dialog"
      aria-label={props["aria-label"] ?? title}
      className={cn("cx-overlay", `cx-overlay-${variant}`, className)}
    >
      <div className="cx-overlay-scrim" data-variant={variant} onClick={onClose} aria-hidden="true" />
      <div className={cn("cx-overlay-panel", panelClassName)} data-variant={variant} data-cx-contain="both">
        {title && <h2 className="cx-overlay-title">{title}</h2>}
        {children}
      </div>
    </FocusScope>
  );
}

/* -------------------------------- focusable ------------------------------- */

type FocusableOwnProps<T extends ElementType> = {
  as?: T;
  /** A (or a click). Not called while `disabled`. */
  onPress?: () => void;
  /** Stays focusable so the player can learn why; A explains instead of acting. */
  disabled?: boolean;
  /** Shown as a toast when a disabled control is pressed. */
  reason?: string;
  /** The scope lands here when it opens. */
  autoFocus?: boolean;
  /** Consume directions (a slider). Return true when handled. */
  onMove?: MoveHandler;
  /** Called when the control takes the ring. */
  onFocused?: () => void;
  ref?: Ref<HTMLElement>;
};

export type FocusableProps<T extends ElementType = "button"> = FocusableOwnProps<T> &
  Omit<ComponentPropsWithoutRef<T>, keyof FocusableOwnProps<T> | "onClick" | "autoFocus">;

/** The one pressable primitive: every button, tile and row is a Focusable. */
export function Focusable<T extends ElementType = "button">({
  as,
  onPress,
  disabled = false,
  reason,
  autoFocus = false,
  onMove,
  onFocused,
  className,
  ref,
  children,
  ...rest
}: FocusableProps<T>) {
  const Tag = (as ?? "button") as ElementType;
  const { push: toast } = useToast();
  const local = useRef<HTMLElement | null>(null);
  const moveRef = useRef(onMove);
  moveRef.current = onMove;
  const hasMove = Boolean(onMove);

  useEffect(() => {
    const element = local.current;
    if (!element || !hasMove) return;
    setMoveHandler(element, (direction) => moveRef.current?.(direction) ?? false);
    return () => setMoveHandler(element, null);
  }, [hasMove]);

  const setRef = (node: HTMLElement | null) => {
    local.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) (ref as { current: HTMLElement | null }).current = node;
  };

  return (
    <Tag
      ref={setRef}
      type={Tag === "button" ? "button" : undefined}
      tabIndex={Tag === "button" ? undefined : -1}
      data-cx-focus=""
      data-cx-autofocus={autoFocus ? "" : undefined}
      aria-disabled={disabled ? "true" : undefined}
      className={cn("cx-focusable", className as string | undefined)}
      onClick={() => {
        if (disabled) {
          if (reason) toast({ title: t("Not available"), description: reason, tone: "danger" });
          return;
        }
        onPress?.();
      }}
      onFocus={onFocused ? () => onFocused() : undefined}
      {...rest}
    >
      {children}
    </Tag>
  );
}

/* -------------------------------- scroller -------------------------------- */

export interface ScrollerProps {
  axis: "x" | "y";
  /**
   * `nearest` moves the least (lists), `start` pins the focused item at the
   * leading padding (rails), `center` keeps it in the middle (pickers).
   */
  align?: "nearest" | "start" | "center";
  /** Remember the last focused child when the ring comes back. */
  group?: boolean;
  /** Moves on this scroller's axis stay inside it. */
  contain?: boolean;
  className?: string;
  trackClassName?: string;
  children: ReactNode;
  "aria-label"?: string;
  role?: string;
}

/**
 * A transform-driven scroller. The viewport clips; the track is translated so
 * the focused element stays visible. Set `scroll-padding` on the viewport (in
 * CSS) for the gap the focused item keeps from the edges.
 */
export function Scroller({
  axis,
  align = "nearest",
  group = false,
  contain = false,
  className,
  trackClassName,
  children,
  ...rest
}: ScrollerProps) {
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const track = trackRef.current;
    const viewport = track?.parentElement;
    if (!track || !viewport) return;
    setTrackPosition(track, trackPosition(track), true);
    // Content that shrinks (a finished download leaves the list) must not
    // leave the track parked past its new end.
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            const focused = document.activeElement;
            if (focused instanceof HTMLElement && track.contains(focused)) reveal(focused, true);
            else setTrackPosition(track, trackPosition(track), true);
          });
    observer?.observe(track);
    observer?.observe(viewport);
    const onWheel = (event: WheelEvent) => {
      const delta = axis === "x" ? event.deltaX || event.deltaY : event.deltaY;
      if (delta === 0) return;
      setTrackPosition(track, trackPosition(track) + delta);
    };
    viewport.addEventListener("wheel", onWheel, { passive: true });
    // The viewport is `overflow: hidden`, which the browser can still scroll
    // on its own (a focus it reveals, find-in-page). Only the track moves.
    const onScroll = () => {
      if (viewport.scrollTop !== 0) viewport.scrollTop = 0;
      if (viewport.scrollLeft !== 0) viewport.scrollLeft = 0;
    };
    viewport.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer?.disconnect();
      viewport.removeEventListener("wheel", onWheel);
      viewport.removeEventListener("scroll", onScroll);
    };
  }, [axis]);

  return (
    <div className={cn("cx-scroller", className)} data-axis={axis} {...rest}>
      <div
        ref={trackRef}
        className={cn("cx-track", trackClassName)}
        data-cx-track={axis}
        data-cx-align={align}
        data-cx-group={group ? "" : undefined}
        data-cx-contain={contain ? axis : undefined}
      >
        {children}
      </div>
    </div>
  );
}
