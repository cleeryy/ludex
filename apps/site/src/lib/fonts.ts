import localFont from "next/font/local";

/**
 * Self-hosted typefaces (SIL OFL 1.1, see ./fonts/OFL-*.txt).
 *
 * - Archivo for display: a grotesque with enough weight and width to carry
 *   poster-scale headlines without looking like a UI font.
 * - Instrument Sans for text: the same family the Ludex app ships, so the
 *   site and the product read as one system.
 * - JetBrains Mono for indices, plate metadata and commands.
 */
export const displayFont = localFont({
  src: "../fonts/archivo-latin.woff2",
  variable: "--font-archivo",
  weight: "100 900",
  style: "normal",
  display: "swap",
  preload: true,
  fallback: ["Helvetica Neue", "Arial", "sans-serif"],
});

export const textFont = localFont({
  src: "../fonts/instrument-sans-latin.woff2",
  variable: "--font-instrument",
  weight: "400 700",
  style: "normal",
  display: "swap",
  preload: true,
  fallback: ["Helvetica Neue", "Arial", "sans-serif"],
});

export const monoFont = localFont({
  src: "../fonts/jetbrains-mono-latin.woff2",
  variable: "--font-jetbrains",
  weight: "100 800",
  style: "normal",
  display: "swap",
  preload: false,
  fallback: ["ui-monospace", "SFMono-Regular", "monospace"],
});
