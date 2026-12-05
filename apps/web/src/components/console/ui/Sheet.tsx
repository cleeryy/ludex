/**
 * Console sheet (M2.5): the shared panel behind every console overlay.
 *
 * A scrim whose veil is opacity only (never `backdrop-filter`), a panel inside
 * the 5 % safe band, and the sheet's own hint strip. Non-modal by design: a
 * couch player must always be able to back out.
 */
export { OverlayShell as Sheet, OverlayRow } from "@/components/big-picture/overlays";
