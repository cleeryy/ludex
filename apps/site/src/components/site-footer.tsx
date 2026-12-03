import Link from "next/link";
import { Wordmark } from "@/components/wordmark";
import { FOOTER_GROUPS, LUDEX_VERSION } from "@/lib/site";

function FooterLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  const external = href.startsWith("http");
  if (external) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className="text-[13.5px] text-ink-muted transition-colors hover:text-ink"
      >
        {children}
        <span className="ml-0.5 text-ink-faint" aria-hidden="true">
          ↗
        </span>
      </a>
    );
  }
  return (
    <Link
      href={href}
      prefetch={false}
      className="text-[13.5px] text-ink-muted transition-colors hover:text-ink"
    >
      {children}
    </Link>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-rule-strong bg-surface">
      <div className="shell">
        <div className="grid gap-12 py-14 lg:grid-cols-[1.1fr_1.6fr] lg:gap-20 lg:py-20">
          <div>
            <p className="label-mono text-ink-faint">Self-hosted · DRM-free · AGPL-3.0</p>
            <p className="display-tight mt-4 max-w-[16ch] text-[1.9rem] text-ink sm:text-[2.2rem]">
              The game library you host yourself.
            </p>
            <Link href="/#download" className="link mt-6 inline-block text-sm font-medium">
              Get the app or the server
            </Link>
          </div>

          <nav aria-label="Footer" className="grid grid-cols-2 gap-x-8 gap-y-10 sm:grid-cols-3">
            {FOOTER_GROUPS.map((group) => (
              <div key={group.title}>
                <h2 className="label-mono border-b border-rule-strong pb-2.5 text-ink">
                  {group.title}
                </h2>
                <ul className="mt-3 space-y-2.5">
                  {group.links.map((link) => (
                    <li key={link.href}>
                      <FooterLink href={link.href}>{link.label}</FooterLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="border-t border-rule-strong pt-8">
          <p className="footer-mark text-ink" aria-hidden="true">
            <Wordmark />
          </p>
        </div>

        <div className="flex flex-col gap-3 border-t border-rule-strong py-6 text-[11px] leading-relaxed text-ink-faint sm:flex-row sm:items-center sm:justify-between">
          <p>
            © 2026 Ludex contributors · AGPL-3.0-or-later · v{LUDEX_VERSION}
          </p>
          <p className="max-w-[62ch] sm:text-right">
            Not affiliated with Valve, GOG, Epic Games, GameVault or IGDB. Ludex
            never distributes games.
          </p>
        </div>
      </div>
      <div className="h-2 bg-signal" aria-hidden="true" />
    </footer>
  );
}
