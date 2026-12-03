import Link from "next/link";
import { Plate } from "@/components/plate";
import { SHOTS } from "@/lib/media";
import { LUDEX_VERSION } from "@/lib/site";

/**
 * Hero: the claim, then the product. One plate on desktop, the phone capture
 * on small screens so the first screenshot is actually legible at 390 px.
 */
export function Hero() {
  return (
    <section aria-labelledby="hero-title">
      <div className="shell">
        <div className="flex items-baseline justify-between gap-4 border-b border-rule-strong py-3">
          <p className="label-mono text-ink">Self-hosted game library</p>
          <p className="label-mono text-ink-faint">
            v{LUDEX_VERSION} <span className="mx-1.5 text-ink-faint">·</span> AGPL-3.0
          </p>
        </div>

        <h1 id="hero-title" className="hero-title mt-8 max-w-[22ch] text-ink sm:mt-9 lg:mt-8">
          The game library you host yourself<span className="text-signal">.</span>
        </h1>

        <div className="mt-8 grid gap-9 pb-12 sm:mt-9 lg:grid-cols-12 lg:gap-x-10 lg:gap-y-8 lg:pb-16">
          <div className="lg:col-span-4 lg:pt-2">
            <p className="max-w-[46ch] text-[16.5px] leading-[1.55] text-ink-muted sm:text-[17px]">
              Point it at the DRM-free archives you already own. Ludex indexes
              them, installs and launches them, and keeps playtime and saves in
              sync across browser, desktop and TV — from one Rust binary on your
              hardware. No vendor account, no storefront, no telemetry.
            </p>

            <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
              <a href="#install" className="btn btn--primary">
                Install the server
              </a>
              <a href="#download" className="btn btn--outline">
                Download the app
              </a>
            </div>

            <p className="mt-5 text-[13px] text-ink-faint">
              <Link
                href="/docs/getting-started/install/"
                prefetch={false}
                className="link"
              >
                Read the install guide
              </Link>{" "}
              <span aria-hidden="true">→</span>
            </p>

            <dl className="mt-9 hidden grid-cols-2 gap-x-6 gap-y-4 border-t border-rule pt-4 sm:grid">
              <div>
                <dt className="label-mono text-ink-faint">Server</dt>
                <dd className="mt-1 text-[13px] text-ink">Rust · SQLite</dd>
              </div>
              <div>
                <dt className="label-mono text-ink-faint">Clients</dt>
                <dd className="mt-1 text-[13px] text-ink">Web · Tauri · TV</dd>
              </div>
              <div>
                <dt className="label-mono text-ink-faint">Desktop</dt>
                <dd className="mt-1 text-[13px] text-ink">Windows · Linux · macOS</dd>
              </div>
              <div>
                <dt className="label-mono text-ink-faint">Status</dt>
                <dd className="mt-1 text-[13px] text-ink">pre-1.0</dd>
              </div>
            </dl>
          </div>

          {/* Desktop: the wide library, bleeding to the right edge. */}
          <div className="hidden lg:col-span-8 lg:block">
            <div className="bleed-right">
              <Plate
                shot={SHOTS.libraryDark}
                index="PLATE 01"
                context="LIBRARY / DARK"
                priority
              />
            </div>
            <p className="label-mono mt-2 text-right text-ink-faint">
              Captured from the demo build, not a mockup
            </p>
          </div>

          {/* Phone: full bleed, cropped to keep the first screen short. */}
          <div className="-mx-[var(--gutter)] order-first lg:hidden">
            <Plate
              shot={SHOTS.homePhone}
              index="PLATE 01"
              context="HOME / MOBILE"
              aspect="5 / 6"
              objectPosition="top"
              priority
            />
            <p className="label-mono px-[var(--gutter)] pt-2 text-ink-faint">
              Captured from the demo build, not a mockup
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
