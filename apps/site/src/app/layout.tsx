import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { displayFont, monoFont, textFont } from "@/lib/fonts";
import { LUDEX_VERSION, SITE_URL, withBase } from "@/lib/site";
import "./global.css";

const title = "Ludex — a self-hosted game library";
const description =
  `Point Ludex at the DRM-free game archives you already own. It indexes them, installs and launches them, tracks playtime and syncs saves from one Rust binary on your own hardware — in a browser, a desktop app or a TV console. v${LUDEX_VERSION}, no vendor account, no telemetry.`;

export const metadata: Metadata = {
  metadataBase: new URL(`${SITE_URL}/`),
  title: {
    default: title,
    template: "%s · Ludex",
  },
  description,
  applicationName: "Ludex",
  category: "games",
  openGraph: {
    title,
    description:
      "A self-hosted library for the DRM-free games you own. One Rust binary, SQLite by default, browser / desktop / TV clients, cloud saves and a real Linux launch stack.",
    url: `${SITE_URL}/`,
    siteName: "Ludex",
    images: [
      {
        url: withBase("/og.png"),
        width: 1280,
        height: 640,
        alt: "Ludex — the game library you host yourself",
      },
    ],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title,
    description:
      "Self-hosted, DRM-free game library. One Rust binary, no vendor account, no telemetry.",
    images: [withBase("/og.png")],
  },
  alternates: {
    canonical: `${SITE_URL}/`,
  },
  icons: {
    icon: [{ url: withBase("/favicon.svg"), type: "image/svg+xml" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light",
  themeColor: "#f2efe8",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${displayFont.variable} ${textFont.variable} ${monoFont.variable}`}
    >
      <body className="flex min-h-screen flex-col">{children}</body>
    </html>
  );
}
