import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useDocumentTitle } from "@/lib/document-title";
import { t } from "@/lib/i18n";
import { useInput } from "@/lib/input/input-provider";
import { uiSound } from "@/lib/ui-sound";
import type { CueId } from "@/lib/ui-sound-specs";
import { useMotionPreference } from "@/lib/use-motion-preference";
import { volumeKeyAction } from "@/lib/volume-osd";
import { useConsoleDisplay } from "@/lib/console/display";
import { usePointerIdle } from "@/lib/console/pointer-idle";
import { consoleLocationFor, consolePathFor, stepTab, type ConsoleLocation } from "@/lib/console/routes";
import { useConsoleAudio } from "@/lib/console/use-console-audio";
import { useBigPicturePrefs } from "@/lib/console/use-controller-prefs";
import { useConsoleRoom } from "@/lib/console/use-console-room";
import { useConsoleSession } from "@/lib/console/use-console-session";
import { OverlayHost } from "@/components/overlay/overlay-host";
import { useToast } from "@/state/toasts";
import { soundEnabled, soundReduced } from "@/theme/console-room";
import { ConsoleProvider, ScreenActiveProvider, type ConsoleApi, type ConsoleNav } from "../core/context";
import { dialogs } from "../core/dialogs";
import { reveal } from "../core/focus";
import {
  mountedEntries,
  popPath,
  pushPath,
  replacePath,
  stackFromPath,
  switchTab,
  topKey,
  topPath,
  type StackState,
} from "../core/stack";
import type { PadKey } from "../core/pad";
import { useConsolePad } from "../core/use-console-pad";
import { DialogHost } from "../ui/dialogs";
import { Legend } from "../ui/glyph";
import { ConsoleToasts } from "../ui/toasts";
import { Backdrop, backdropStore } from "./backdrop";
import { LaunchPlate } from "./launch-plate";
import { PowerMenu } from "./power-menu";
import { getHomePrefs } from "../data/settings-home";
import { useConsoleNativeEvents, useInstallCues, useLibraryRefreshOnReturn } from "./use-console-events";
import { useConsoleLaunch } from "./use-console-launch";
import { useConsoleTheme, useGlyphFamilySync } from "./use-console-theme";
import { VolumeOsd } from "./volume-osd";

/* --------------------------------------------------------------------------
   The Console shell.

   One root owns the theme, the scale, the safe area, the wall, the legend and
   the screen stack. Screens are kept alive: the five tabs stay mounted once
   visited and pushed screens sit on top, so B (or a bumper) returns to the
   exact element, scroll position and filter the player left — there is no
   state to restore because nothing was torn down.
   -------------------------------------------------------------------------- */

export interface ConsoleShellProps {
  /** Builds the screen for a location. Kept out of the shell so it stays a frame. */
  renderScreen: (location: ConsoleLocation) => ReactNode;
}

export function ConsoleShell({ renderScreen }: ConsoleShellProps) {
  useDocumentTitle(t("Console"));
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const input = useInput();
  const { push: pushToast } = useToast();
  const [room] = useConsoleRoom();
  const [prefs] = useBigPicturePrefs();
  const { style: displayStyle } = useConsoleDisplay();
  const motion = useMotionPreference();
  const session = useConsoleSession();
  const pad = useConsolePad();
  const audio = useConsoleAudio();
  useConsoleNativeEvents();

  const rootRef = useRef<HTMLDivElement>(null);
  usePointerIdle(rootRef);

  const theme = useConsoleTheme();
  const padFamily = useGlyphFamilySync(pad.connected, pad.family);

  /* -------------------------------- sound -------------------------------- */

  useEffect(() => {
    void uiSound.preload();
    const unlock = () => uiSound.resume();
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      uiSound.stopAll();
    };
  }, []);
  useEffect(() => {
    uiSound.setPrefs({ ...prefs.sound, enabled: soundEnabled(room) });
    uiSound.setReducedMotion(motion.reduce || soundReduced(room));
  }, [prefs.sound, room, motion.reduce]);
  useEffect(() => {
    uiSound.setGameRunning(session.runningGame !== null);
  }, [session.runningGame]);

  const lastInput = input.lastInput;
  const pulse = input.pulse;
  const lastInputRef = useRef(lastInput);
  lastInputRef.current = lastInput;
  const cue = useCallback(
    (id: CueId) => {
      uiSound.play(id);
      // A keyboard or a mouse never rumbles the pad lying on the table.
      if (lastInputRef.current === "pad") pulse(id);
    },
    [pulse],
  );
  useInstallCues(cue);
  useLibraryRefreshOnReturn();

  /* -------------------------------- router ------------------------------- */

  const [stack, setStack] = useState<StackState>(() => stackFromPath(pathname));
  const stackRef = useRef(stack);
  stackRef.current = stack;
  const [powerOpen, setPowerOpen] = useState(() => consoleLocationFor(pathname)?.surface === "power");

  // An outside navigation (deep link, tray, desktop shortcut) rebuilds the
  // stack; the Console's own moves already match the URL and fall through.
  useEffect(() => {
    if (consoleLocationFor(pathname)?.surface === "power") {
      setPowerOpen(true);
      navigate(consolePathFor("home"), { replace: true });
      return;
    }
    if (pathname.replace(/\/+$/, "") === topPath(stackRef.current)) return;
    dialogs.closeAll();
    setStack((current) => stackFromPath(pathname, current));
  }, [pathname, navigate]);

  // A cold start on the bare Console address opens the tab the player chose
  // in Settings → Home. A deep link always wins.
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    if (getHomePrefs().startOn !== "library") return;
    if (consoleLocationFor(pathname)?.surface !== "home") return;
    navigate(consolePathFor("library"), { replace: true });
  }, [pathname, navigate]);

  const commit = useCallback(
    (next: StackState) => {
      stackRef.current = next;
      setStack(next);
      navigate(topPath(next), { replace: true });
    },
    [navigate],
  );

  const nav = useMemo<ConsoleNav>(() => {
    const top = topPath(stack);
    const location = consoleLocationFor(top) ?? { surface: "home", gameId: null, collectionId: null, section: null };
    const apply = (next: StackState, cueOnPush = false) => {
      const current = stackRef.current;
      if (next === current) return;
      if (cueOnPush && next.pushed.length > current.pushed.length) uiSound.play("openGroup");
      commit(next);
    };
    return {
      tab: stack.tab,
      location,
      depth: stack.pushed.length,
      go: (path) => apply(pushPath(stackRef.current, path), true),
      back: () => apply(popPath(stackRef.current)),
      switchTab: (tab, path) => apply(switchTab(stackRef.current, tab, path)),
      replace: (path) => apply(replacePath(stackRef.current, path)),
    };
  }, [stack, commit]);
  const navRef = useRef(nav);
  navRef.current = nav;

  /* -------------------------------- launch ------------------------------- */

  const { setRunningGame } = session;
  const { state: launchState, launch, dismiss: dismissLaunch } = useConsoleLaunch(setRunningGame);

  /* ------------------------------- the API ------------------------------- */

  const api = useMemo<ConsoleApi>(
    () => ({
      nav,
      session,
      pad: { connected: pad.connected, family: padFamily, name: pad.name, scopeOptions: pad.scopeOptions },
      cue,
      toast: pushToast,
      confirm: dialogs.confirm,
      choose: dialogs.choose,
      keyboard: dialogs.keyboard,
      openPower: () => {
        uiSound.play("openGroup");
        setPowerOpen(true);
      },
      launch,
      setBackdrop: backdropStore.set,
      globalShortcut: (key: PadKey) => {
        const current = navRef.current;
        switch (key) {
          case "lb":
            return current.depth === 0 ? () => current.switchTab(stepTab(current.tab, -1)) : null;
          case "rb":
            return current.depth === 0 ? () => current.switchTab(stepTab(current.tab, 1)) : null;
          case "y":
            return current.location.surface === "search" ? null : () => current.go(consolePathFor("search"));
          case "start":
            return () => {
              uiSound.play("openGroup");
              setPowerOpen(true);
            };
          default:
            return null;
        }
      },
    }),
    [nav, session, pad.connected, padFamily, pad.name, pad.scopeOptions, cue, pushToast, launch],
  );

  /* ----------------------------- window events ---------------------------- */

  // Media keys on a remote or a keyboard drive the system volume.
  const audioRef = useRef(audio);
  audioRef.current = audio;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const action = volumeKeyAction(event.key);
      if (!action || !audioRef.current.supported) return;
      event.preventDefault();
      if (action === "toggleMute") audioRef.current.toggleMute();
      else audioRef.current.step(action === "up" ? 1 : -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // A resize (or a new UI scale) moves every rectangle: re-seat the tracks.
  useEffect(() => {
    const onResize = () => {
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && rootRef.current?.contains(focused)) reveal(focused, true);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  useEffect(() => {
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && rootRef.current?.contains(focused)) reveal(focused, true);
  }, [displayStyle]);

  useEffect(() => () => backdropStore.set(null), []);

  /* -------------------------------- render ------------------------------- */

  const activeKey = topKey(stack);
  const overlayUp = powerOpen || launchState !== null;
  const hosts = mountedEntries(stack).map((item) => ({ item, active: item.key === activeKey }));

  return (
    <ConsoleProvider value={api}>
      <div
        ref={rootRef}
        className="cx-root"
        style={{ ...theme.style, ...displayStyle }}
        {...theme.attributes}
        data-cx-root="true"
        data-cx-surface={nav.location.surface}
        data-cx-input={lastInput}
      >
        <Backdrop enabled={theme.wall === "artwork"} />
        <div className="cx-stage" inert={overlayUp || undefined}>
          {hosts.map(({ item, active }) => {
            const location = consoleLocationFor(item.path);
            if (!location) return null;
            return (
              <ScreenActiveProvider key={item.key} value={active && !overlayUp}>
                <div className="cx-screen-host" hidden={!active} data-cx-host={location.surface}>
                  {renderScreen(location)}
                </div>
              </ScreenActiveProvider>
            );
          })}
        </div>
        {powerOpen && <PowerMenu onClose={() => setPowerOpen(false)} />}
        {launchState && <LaunchPlate state={launchState} onDismiss={dismissLaunch} />}
        <DialogHost />
        <ConsoleToasts />
        <VolumeOsd osd={audio.osd} />
        <Legend />
      </div>
      {/* The in-game overlay, when its gesture is made while the Console
          itself has the focus. Over a game it is a window of its own; here it
          is drawn in place, and without it the desktop app would count an
          overlay as open that nothing drew. Outside the Console root so the
          Console's own scale and `inert` do not apply to it. */}
      <OverlayHost preview={false} />
    </ConsoleProvider>
  );
}
