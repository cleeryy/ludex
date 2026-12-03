import Link from "next/link";
import { MobileMenu } from "@/components/mobile-menu";
import { ThemeToggle } from "@/components/theme-toggle";
import { Wordmark } from "@/components/wordmark";
import { GITHUB_URL } from "@/lib/site";

const LINKS = [
  { label: "Install", href: "/#install" },
  { label: "Surfaces", href: "/#surfaces" },
  { label: "Why Ludex", href: "/#why" },
  { label: "What's inside", href: "/#features" },
];

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-rule bg-surface">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-[60] focus:border focus:border-rule-strong focus:bg-surface focus:px-3 focus:py-2 focus:text-sm"
      >
        Skip to content
      </a>

      <div className="shell flex h-[60px] items-center justify-between gap-6 lg:h-16">
        <Link
          href="/"
          aria-label="Ludex — home"
          className="shrink-0 text-[1.35rem] text-ink transition-opacity hover:opacity-70"
        >
          <Wordmark />
        </Link>

        <nav aria-label="Primary" className="hidden items-center gap-7 lg:flex">
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-[13px] font-medium text-ink-muted transition-colors hover:text-ink"
            >
              {link.label}
            </Link>
          ))}
          <Link
            href="/docs/"
            prefetch={false}
            className="text-[13px] font-medium text-ink-muted transition-colors hover:text-ink"
          >
            Docs
          </Link>
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            className="text-[13px] font-medium text-ink-muted transition-colors hover:text-ink"
          >
            GitHub ↗
          </a>
        </nav>

        <div className="hidden items-center gap-3 lg:flex">
          <ThemeToggle />
          <Link href="/#download" className="btn btn--primary btn--sm">
            Download
          </Link>
        </div>

        <div className="flex items-center gap-2 lg:hidden">
          <Link href="/#download" className="btn btn--primary btn--sm h-10">
            Download
          </Link>
          <ThemeToggle className="h-10 w-10" />
          <MobileMenu />
        </div>
      </div>
    </header>
  );
}
