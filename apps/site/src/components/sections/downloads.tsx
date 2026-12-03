import Link from "next/link";
import { DownloadPicker } from "@/components/download-picker";
import { SectionLabel } from "@/components/section-label";
import { LUDEX_VERSION, RELEASES_URL } from "@/lib/site";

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
          <div className="min-w-0 lg:col-span-4">
            <p className="display text-[clamp(3.4rem,6vw,5.2rem)] text-band-ink">
              v{LUDEX_VERSION}
            </p>
            <p className="label-mono mt-3 text-band-ink-faint">AGPL-3.0-or-later · pre-1.0</p>
            <h2
              id="download-title"
              className="mt-8 max-w-[20ch] text-[1.65rem] font-semibold leading-[1.15] tracking-[-0.02em] text-band-ink sm:text-[1.9rem]"
            >
              Take the app.
              <br />
              Or the whole server.
            </h2>
            <p className="mt-4 max-w-[40ch] text-[14.5px] leading-[1.6] text-band-ink-muted">
              The desktop app installs, launches and tracks. The server holds the library. Both
              ship from the same repository and the same release.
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
            <p className="mt-6 border-t border-band-rule pt-4 text-[12px] leading-relaxed text-band-ink-faint">
              No store, no account. Installers point at the latest tag; the release page lists
              every asset for that tag.
            </p>
          </div>

          <div className="min-w-0 lg:col-span-8">
            <DownloadPicker />
          </div>
        </div>
      </div>
    </section>
  );
}
