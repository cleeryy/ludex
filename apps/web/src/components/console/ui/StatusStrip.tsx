/**
 * Console status strip (M2.5): the top row of the shell.
 *
 * It is the `SystemBar` the 2026-12 redesign built — monogram, quiet state,
 * downloads, network, pad battery, clock, avatar — re-exported under the
 * console's own name so the shell no longer imports the old Big Picture
 * directory for its chrome. It takes no focus: the strip is status only.
 */
export { SystemBar as StatusStrip } from "@/components/big-picture/system-bar";
export type { SystemBarProps as StatusStripProps } from "@/components/big-picture/system-bar";
