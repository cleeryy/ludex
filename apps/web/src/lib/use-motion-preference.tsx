import { useEffect, useState } from "react";
import { useOptionalSettings } from "@/state/settings";
import { motionPreference, type MotionPreference } from "@/lib/motion-preference";

/* --------------------------------------------------------------------------
   The central motion hook (M1.1).

   Every animated surface asks this instead of `useReducedMotion()`: the mode is
   the player's device preference (`full` / `calm` / `off`), so an OS
   `prefers-reduced-motion` no longer silences an animation the player asked
   for. The OS answer is still read, for the Settings > Appearance hint only.

   `reduce` is true for every mode but `full` (a component with a single
   simplified path stays safe when it forgets `none`); `none` is the strict
   instant switch.
   -------------------------------------------------------------------------- */

function systemReduced(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The OS query, live. Used by the Settings hint. */
export function useSystemReducedMotion(): boolean {
  const [reduce, setReduce] = useState(systemReduced);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduce(media.matches);
    onChange();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  return reduce;
}

export function useMotionPreference(): MotionPreference {
  // No provider (an isolated component, a test): full motion, OS reported but
  // never applied. The app always mounts SettingsProvider above every screen.
  const mode = useOptionalSettings()?.motion ?? "full";
  const reduce = useSystemReducedMotion();
  return motionPreference(mode, reduce);
}
