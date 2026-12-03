"use client";

import { useEffect, useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { cn } from "@/lib/cn";
import {
  INSTALLER_SCRIPTS,
  LUDEX_VERSION,
  LATEST_RELEASE_URL,
  RELEASE_ASSETS,
  RELEASES_URL,
  withBase,
} from "@/lib/site";

type Os = "windows" | "linux" | "macos" | "mobile" | "unknown";

type Recommendation = {
  /** Small label above the build name. */
  tag: string;
  title: string;
  /** Asset name, or the reason there is no asset for this device. */
  asset: string | null;
  meta: string;
  cta: { label: string; href: string };
};

const RECOMMENDATIONS: Record<Exclude<Os, "unknown">, Recommendation> = {
  windows: {
    tag: "Windows detected",
    title: "Windows x64",
    asset: RELEASE_ASSETS.windows,
    meta: "NSIS installer · per-user, no elevation · not code-signed",
    cta: { label: "Download for Windows", href: LATEST_RELEASE_URL },
  },
  linux: {
    tag: "Linux detected",
    title: "Linux x64",
    asset: RELEASE_ASSETS.appimage,
    meta: ".deb and .rpm are in the same release · glibc, x86_64",
    cta: { label: "Download for Linux", href: LATEST_RELEASE_URL },
  },
  macos: {
    tag: "macOS detected",
    title: "macOS universal",
    asset: RELEASE_ASSETS.macos,
    meta: "Universal DMG, Apple silicon and Intel · not notarized",
    cta: { label: "Download for macOS", href: LATEST_RELEASE_URL },
  },
  mobile: {
    tag: "This device",
    title: "No mobile build",
    asset: null,
    meta: "The desktop app runs on Windows, Linux and macOS. On a phone or tablet the server's web client is the client.",
    cta: { label: "Install the server", href: "/docs/getting-started/install/" },
  },
};

const FALLBACK: Recommendation = {
  tag: "Recommended build",
  title: "Pick your platform",
  asset: null,
  meta: "Windows, Linux and macOS installers ship in every release. x86_64 only.",
  cta: { label: "All releases", href: RELEASES_URL },
};

const PLATFORMS = [
  {
    id: "windows" as const,
    name: "Windows x64",
    assets: RELEASE_ASSETS.windows,
    detail: "NSIS installer · per-user · not code-signed",
    href: LATEST_RELEASE_URL,
  },
  {
    id: "linux" as const,
    name: "Linux x64",
    assets: `${RELEASE_ASSETS.appimage} · ${RELEASE_ASSETS.deb} · ${RELEASE_ASSETS.rpm}`,
    detail: "AppImage · .deb · .rpm · x86_64",
    href: LATEST_RELEASE_URL,
  },
  {
    id: "macos" as const,
    name: "macOS",
    assets: RELEASE_ASSETS.macos,
    detail: "Universal DMG · not notarized",
    href: LATEST_RELEASE_URL,
  },
  {
    id: "server" as const,
    name: "Server",
    assets: RELEASE_ASSETS.server,
    detail: "Bare binary · Docker image · SQLite or PostgreSQL",
    href: "/docs/getting-started/install/",
  },
];

function detectOs(): Os {
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string; architecture?: string };
  };
  const ua = navigator.userAgent.toLowerCase();
  const platform = (nav.userAgentData?.platform ?? navigator.platform ?? "").toLowerCase();
  const touchMac = platform.includes("mac") && navigator.maxTouchPoints > 1;

  if (/android|iphone|ipad|ipod|mobile/.test(ua) || touchMac) return "mobile";
  // The desktop bundles are x86_64 only; do not hand an ARM machine a binary
  // that cannot run.
  if (nav.userAgentData?.architecture === "arm") return "unknown";
  if (platform.includes("win") || /windows/.test(ua)) return "windows";
  if (platform.includes("mac") || /mac os x/.test(ua)) return "macos";
  if (/linux|x11/.test(platform) || /linux|x11/.test(ua)) {
    return platform.includes("cros") ? "unknown" : "linux";
  }
  return "unknown";
}

/**
 * The recommendation is resolved in an effect, never during render: the static
 * export has no navigator, so the server paints the fallback and the first
 * client render matches it. Nothing is hidden behind JS — the full asset list
 * and the installer scripts are always in the markup.
 */
export function DownloadPicker() {
  const [os, setOs] = useState<Os | null>(null);

  useEffect(() => {
    setOs(detectOs());
  }, []);

  const rec = os && os !== "unknown" ? RECOMMENDATIONS[os] : FALLBACK;
  const current = os === "windows" || os === "linux" || os === "macos" ? os : null;
  const href = (path: string) => (path.startsWith("http") ? path : withBase(path));

  return (
    <div>
      <div className="border border-band-rule-strong">
        <div className="flex items-center justify-between gap-3 border-b border-band-rule px-4 py-2.5">
          <p className="label-mono text-band-ink-faint">
            <span className="mr-2 inline-block h-1.5 w-1.5 bg-signal align-[0.08em]" aria-hidden="true" />
            <span aria-live="polite">{rec.tag}</span>
          </p>
          <p className="label-mono text-band-ink-faint">v{LUDEX_VERSION}</p>
        </div>

        <div className="p-4 sm:p-5">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <p className="display-tight text-[1.7rem] text-band-ink sm:text-[1.85rem]">
                {rec.title}
              </p>
              {rec.asset ? (
                <p className="mt-1.5 overflow-x-auto whitespace-nowrap font-mono text-[11.5px] text-band-ink-muted">
                  {rec.asset}
                </p>
              ) : null}
              <p className="mt-2 max-w-[52ch] text-[12px] leading-relaxed text-band-ink-faint">
                {rec.meta}
              </p>
            </div>
            <a
              href={href(rec.cta.href)}
              {...(rec.cta.href.startsWith("http")
                ? { target: "_blank", rel: "noreferrer" }
                : {})}
              className="btn btn--primary w-full shrink-0 sm:w-auto"
            >
              {rec.cta.label}
              <span aria-hidden="true">
                {rec.cta.href.startsWith("http") ? "↗" : "→"}
              </span>
            </a>
          </div>
        </div>
      </div>

      <p className="label-mono mt-6 text-band-ink-faint">All builds</p>
      <ul className="mt-2 border-t border-band-rule-strong">
        {PLATFORMS.map((platform) => (
          <li
            key={platform.id}
            className={cn(
              "border-b border-band-rule",
              current === platform.id && "border-l-2 border-l-signal pl-3",
            )}
          >
            <a
              href={href(platform.href)}
              {...(platform.href.startsWith("http")
                ? { target: "_blank", rel: "noreferrer" }
                : {})}
              className="group flex items-center justify-between gap-6 py-4"
            >
              <span className="min-w-0">
                <span className="flex flex-wrap items-baseline gap-x-2.5">
                  <span className="text-[1.15rem] font-semibold tracking-[-0.015em] text-band-ink transition-colors group-hover:text-signal">
                    {platform.name}
                  </span>
                  {current === platform.id ? (
                    <span className="label-mono text-signal">This machine</span>
                  ) : null}
                </span>
                <span className="mt-0.5 block font-mono text-[11px] leading-relaxed text-band-ink-muted [overflow-wrap:anywhere]">
                  {platform.assets}
                </span>
                <span className="mt-0.5 block text-[11.5px] text-band-ink-faint">
                  {platform.detail}
                </span>
              </span>
              <span
                className="shrink-0 text-[1.2rem] text-band-ink-faint transition-transform group-hover:translate-x-1 group-hover:text-signal"
                aria-hidden="true"
              >
                {platform.href.startsWith("http") ? "↗" : "→"}
              </span>
            </a>
          </li>
        ))}
      </ul>

      <div className="mt-6">
        <p className="label-mono text-band-ink-faint">
          One line <span className="mx-1.5 text-band-rule-strong">/</span> verifies the minisign
          signature before installing
        </p>
        <div className="cmdline mt-2">
          {[INSTALLER_SCRIPTS.linux, INSTALLER_SCRIPTS.windows].map((script) => (
            <div key={script.label} className="cmdline__row">
              <div className="min-w-0 flex-1">
                <p className="label-mono text-band-ink-faint">{script.label}</p>
                <code className="mt-1 block">{script.command}</code>
              </div>
              <CopyButton text={script.command} />
            </div>
          ))}
        </div>
      </div>

      <div className="mt-6 grid gap-3 border-t border-band-rule pt-4 text-[11.5px] leading-relaxed text-band-ink-faint sm:grid-cols-2 sm:gap-8">
        <p>
          Every release publishes{" "}
          <span className="font-mono text-band-ink-muted">SHA256SUMS</span> and a minisign
          signature. Check both before you run an installer.
        </p>
        <p>
          Arch: the <span className="font-mono text-band-ink-muted">ludex-bin</span> recipe is
          prepared in the repository and attached to each release as{" "}
          <span className="font-mono text-band-ink-muted">ludex-bin.PKGBUILD</span>. It is not
          published on the AUR yet.
        </p>
        <p className="sm:col-span-2">
          Windows and macOS builds are not signed, so the OS will warn. Linux and Windows builds
          are x86_64 only.
        </p>
      </div>
    </div>
  );
}
