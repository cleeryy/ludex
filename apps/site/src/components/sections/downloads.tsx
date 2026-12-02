import Link from "next/link";
import { SectionLabel } from "@/components/section-label";
import {
  LATEST_RELEASE_URL,
  LUDEX_VERSION,
  RELEASES_URL,
} from "@/lib/site";

const PLATFORMS = [
  {
    name: "Windows x64",
    detail: "NSIS installer · per-user · not code-signed",
    href: LATEST_RELEASE_URL,
    external: true,
  },
  {
    name: "Linux x64",
    detail: "AppImage · .deb · .rpm · AUR ludex-bin",
    href: LATEST_RELEASE_URL,
    external: true,
  },
  {
    name: "macOS",
    detail: "Universal DMG · not notarized",
    href: LATEST_RELEASE_URL,
    external: true,
  },
  {
    name: "Server",
    detail: "Docker image · bare binary · SQLite or PostgreSQL",
    href: "/docs/getting-started/install/",
    external: false,
  },
];

export function Downloads() {
  return (
    <section id="download" aria-labelledby="download-title" className="band-dark scroll-mt-16">
      <div className="shell py-16 sm:py-20 lg:py-28">
        <SectionLabel
          index="05"
          label="Download"
          meta={`v${LUDEX_VERSION} · pre-1.0`}
          tone="dark"
        />

        <div className="mt-8 grid gap-10 lg:mt-12 lg:grid-cols-12 lg:gap-14">
          <div className="lg:col-span-4">
            <p className="display text-[clamp(3.4rem,6vw,5.2rem)] text-cream">
              v{LUDEX_VERSION}
            </p>
            <p className="label-mono mt-3 text-cream-3">AGPL-3.0-or-later · pre-1.0</p>
            <h2 id="download-title" className="mt-8 max-w-[20ch] text-[1.65rem] font-semibold leading-[1.15] tracking-[-0.02em] text-cream sm:text-[1.9rem]">
              Take the app.
              <br />
              Or the whole server.
            </h2>
            <p className="mt-4 max-w-[40ch] text-[14.5px] leading-[1.6] text-cream-2">
              The desktop app installs, launches and tracks. The server holds the
              library. Both ship from the same repository and the same release.
            </p>
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
              <a
                href={RELEASES_URL}
                target="_blank"
                rel="noreferrer"
                className="btn btn--primary"
              >
                All releases
              </a>
              <Link
                href="/docs/getting-started/desktop-install/"
                prefetch={false}
                className="btn btn--on-dark"
              >
                Install guide
              </Link>
            </div>
          </div>

          <div className="lg:col-span-8">
            <ul className="border-t border-cream/25">
              {PLATFORMS.map((platform) => {
                const content = (
                  <>
                    <span>
                      <span className="block text-[1.3rem] font-semibold tracking-[-0.02em] text-cream transition-colors group-hover:text-signal">
                        {platform.name}
                      </span>
                      <span className="mt-1 block text-[12.5px] text-cream-3">
                        {platform.detail}
                      </span>
                    </span>
                    <span
                      className="text-[1.2rem] text-cream-3 transition-transform group-hover:translate-x-1 group-hover:text-signal"
                      aria-hidden="true"
                    >
                      {platform.external ? "↗" : "→"}
                    </span>
                  </>
                );

                return (
                  <li key={platform.name} className="border-b border-cream/20">
                    {platform.external ? (
                      <a
                        href={platform.href}
                        target="_blank"
                        rel="noreferrer"
                        className="group flex items-center justify-between gap-6 py-5"
                      >
                        {content}
                      </a>
                    ) : (
                      <Link
                        href={platform.href}
                        prefetch={false}
                        className="group flex items-center justify-between gap-6 py-5"
                      >
                        {content}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>

            <div className="mt-6 grid gap-3 border-t border-cream/20 pt-4 text-[12px] leading-relaxed text-cream-3 sm:grid-cols-2 sm:gap-8">
              <p>
                Every release publishes{" "}
                <span className="font-mono text-cream-2">SHA256SUMS</span> and a
                minisign signature. Check both before you run an installer.
              </p>
              <p>
                Windows and macOS builds are not signed yet, so the OS will warn.
                Linux and Windows builds are x86_64 only.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
