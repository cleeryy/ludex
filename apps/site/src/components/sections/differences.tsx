import Link from "next/link";
import { SectionLabel } from "@/components/section-label";

const POINTS = [
  {
    index: "01",
    versus: "Playnite · Heroic",
    title: "The catalogue lives on your server.",
    body: "Playnite and Heroic keep their library on the PC that runs them. Ludex keeps it in SQLite or PostgreSQL on the server, so the desktop, the phone and the TV see the same thing. GameVault also self-hosts; Ludex does it as one binary with no external database by default.",
  },
  {
    index: "02",
    versus: "Heroic · Playnite",
    title: "No store account in the middle.",
    body: "Heroic exists to log into Epic, GOG and Amazon. Playnite integrates the same stores. Ludex indexes archives already on your disk: no vendor login, no store API, no library you cannot export. Your files stay in a folder you can open.",
  },
  {
    index: "03",
    versus: "GameVault · Playnite",
    title: "A TV mode served by the server.",
    body: "GameVault has no console shell. Heroic's fullscreen mode and Playnite's fullscreen mode run on the PC that owns the library. Ludex serves its console shell from the server: a mini PC or a Sunshine stream opens the same library, with layouts checked from 720p to 4K and 5% overscan.",
  },
  {
    index: "04",
    versus: "Playnite · Heroic",
    title: "Linux is the target, not a port.",
    body: "Proton, GE-Proton, UMU, Wine and Gamescope are part of the launch path, with ProtonDB tiers, signed compatibility rules and portable run.sh / install.sh bundles. Playnite does not run on Linux. Heroic launches what stores give it; Ludex launches the archives you own.",
  },
];

export function Differences() {
  return (
    <section
      id="why"
      aria-labelledby="why-title"
      className="scroll-mt-16 border-y border-rule-strong bg-surface-raised"
    >
      <div className="shell py-16 sm:py-20 lg:py-28">
        <SectionLabel index="03" label="Why Ludex" meta="Compared honestly" />

        <div className="mt-8 grid gap-6 lg:mt-12 lg:grid-cols-12 lg:items-end lg:gap-10">
          <h2 id="why-title" className="section-title text-ink lg:col-span-7">
            A launcher keeps a list.
            <br />
            Ludex keeps a library.
          </h2>
          <p className="max-w-[48ch] text-[15.5px] leading-[1.6] text-ink-muted lg:col-span-5 lg:pb-1">
            Playnite, Heroic and GameVault are good at what they do. Ludex starts
            from another assumption: the library is yours, it lives on your
            server, and every screen is a client.
          </p>
        </div>

        <div className="mt-12 grid gap-x-12 gap-y-10 sm:grid-cols-2 lg:mt-16">
          {POINTS.map((point) => (
            <article key={point.index} className="border-t border-rule-mid pt-4">
              <p className="label-mono flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <span className="text-signal-deep">{point.index}</span>
                <span className="text-ink-faint" aria-hidden="true">
                  /
                </span>
                <span className="text-ink-faint">vs. {point.versus}</span>
              </p>
              <h3 className="display-tight mt-3 max-w-[20ch] text-[1.55rem] text-ink sm:text-[1.75rem]">
                {point.title}
              </h3>
              <p className="mt-3 max-w-[52ch] text-[14px] leading-[1.65] text-ink-muted">
                {point.body}
              </p>
            </article>
          ))}
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-rule-strong pt-5 text-[13.5px] sm:flex-row sm:items-center sm:justify-between">
          <p className="label-mono text-ink-faint">
            GameVault column compiled from public docs, November 2026
          </p>
          <p className="flex flex-wrap gap-x-6 gap-y-2">
            <Link href="/docs/reference/feature-parity/" prefetch={false} className="link">
              GameVault parity, row by row
            </Link>
            <Link href="/docs/reference/competitive-roadmap/" prefetch={false} className="link">
              Competitive roadmap
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
