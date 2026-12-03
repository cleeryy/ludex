import Link from "next/link";
import { SectionLabel } from "@/components/section-label";

const FEATURES = [
  {
    title: "Resumable by default",
    body: "A dropped download resumes from its .part file, and every archive is checked against its full SHA-256 before the first byte is installed.",
  },
  {
    title: "Three install transports",
    body: "Classic HTTP, ZIP per-entry streaming and parallel file-manifest installs for pre-extracted archives. Each one resumes; the queue survives a restart.",
  },
  {
    title: "Disk reservations, not surprises",
    body: "One install at a time, reorderable, with per-volume space projections before a job starts and an install history you can read.",
  },
  {
    title: "Saves that follow the machine",
    body: "Manual snapshots from the browser and automatic post-session sync from the desktop, discovered through Ludusavi manifests and stored per account.",
  },
  {
    title: "Linux without a wiki tab",
    body: "Proton, GE-Proton, UMU, Wine and Gamescope launch plans, with ProtonDB ratings, signed compatibility rules and automatic revert after repeated failures.",
  },
  {
    title: "Metadata you can correct",
    body: "IGDB with a no-key Steam Store fallback, manual matching, 2× covers, 1080p backgrounds and trailers cached locally instead of hotlinked.",
  },
  {
    title: "Security you can inspect",
    body: "Argon2id hashes, TOTP 2FA, OIDC SSO, revocable device sessions, ldx_ API keys, HMAC-signed webhooks and minisign-verified desktop updates.",
  },
  {
    title: "Admin that finds problems",
    body: "Library health reports missing archives, orphaned art, duplicates and metadata gaps. VirusTotal hashes and Prometheus metrics are built in.",
  },
];

const ALSO = [
  "ROM roots + emulator registry",
  "Achievements",
  "Discord Rich Presence",
  "Share links",
  "13 locales",
  "8 themes",
  "Command palette",
  "Controller overlay",
];

export function Features() {
  return (
    <section id="features" aria-labelledby="features-title" className="scroll-mt-16">
      <div className="shell py-16 sm:py-20 lg:py-28">
        <SectionLabel index="04" label="What's inside" meta="Eight things that matter" />

        <div className="mt-8 grid gap-6 lg:mt-12 lg:grid-cols-12 lg:items-end lg:gap-10">
          <h2 id="features-title" className="section-title text-ink lg:col-span-7">
            The unglamorous
            <br />
            parts, done.
          </h2>
          <p className="max-w-[48ch] text-[15.5px] leading-[1.6] text-ink-muted lg:col-span-5 lg:pb-1">
            A library is won or lost in the install pipeline, the save path and
            the Linux launcher. These are the places Ludex spends its
            complexity.
          </p>
        </div>

        <div className="mt-12 grid gap-x-12 sm:grid-cols-2 lg:mt-16">
          {FEATURES.map((feature, index) => (
            <article
              key={feature.title}
              className="grid grid-cols-[34px_1fr] gap-x-3 border-t border-rule-strong py-6"
            >
              <span className="label-mono pt-1 text-signal-deep">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div>
                <h3 className="display-tight text-[1.2rem] text-ink">{feature.title}</h3>
                <p className="mt-2 max-w-[52ch] text-[13.5px] leading-[1.6] text-ink-muted">
                  {feature.body}
                </p>
              </div>
            </article>
          ))}
        </div>

        <div className="mt-6 border-t border-rule-strong pt-4">
          <p className="label-mono text-ink-faint">Also shipped</p>
          <ul className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 sm:gap-x-0">
            {ALSO.map((item, index) => (
              <li key={item} className="flex items-center text-[13px] text-ink-muted">
                {index > 0 ? (
                  <span className="mx-3 hidden text-ink-faint sm:inline" aria-hidden="true">
                    ·
                  </span>
                ) : null}
                {item}
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-12 border border-rule-strong border-l-4 border-l-signal">
          <div className="p-6 sm:p-8">
            <p className="label-mono text-signal-deep">Roadmap · not shipped</p>
            <div className="mt-3 grid gap-4 lg:grid-cols-12 lg:gap-8">
              <h3 className="display-tight text-[1.5rem] text-ink lg:col-span-5">
                Recomp and native ports, bring your own ROM.
              </h3>
              <div className="lg:col-span-7">
                <p className="max-w-[54ch] text-[13.5px] leading-[1.6] text-ink-muted">
                  Link an upstream open-source recompilation release, point it at
                  a ROM dump you own, and keep saves across updates. The model is
                  designed and documented; it is not in a release yet. Passkeys
                  and a GameVault importer are queued behind it.
                </p>
                <Link
                  href="/docs/reference/competitive-roadmap/"
                  prefetch={false}
                  className="link mt-3 inline-block text-[13px] font-medium"
                >
                  Read the roadmap
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
