import type { ReactNode } from "react";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { SiteProvider } from "@/components/provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { Wordmark } from "@/components/wordmark";
import { source } from "@/lib/source";
import { CHANGELOG_URL, GITHUB_URL, LUDEX_VERSION } from "@/lib/site";

function SidebarFooter() {
  return (
    <div className="mt-2 border-t border-rule pt-4">
      <p className="label-mono text-ink">Ludex v{LUDEX_VERSION}</p>
      <p className="mt-2 text-[11.5px] leading-relaxed text-ink-faint">
        Generated from the canonical <span className="font-mono">docs/</span>{" "}
        folder. Every page is in the repository.
      </p>
      <a
        href={GITHUB_URL}
        target="_blank"
        rel="noreferrer"
        className="label-mono mt-3 inline-block text-ink underline decoration-signal underline-offset-4"
      >
        Repository ↗
      </a>
    </div>
  );
}

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <SiteProvider>
      <DocsLayout
        tree={source.pageTree}
        nav={{
          title: <Wordmark className="text-[1.28rem] text-ink" />,
          url: "/",
          children: (
            <div className="ms-auto flex w-max items-center">
              <ThemeToggle size="sm" />
            </div>
          ),
        }}
        links={[
          { text: "← Product", url: "/" },
          { text: "Changelog", url: CHANGELOG_URL, external: true },
          { text: "GitHub", url: GITHUB_URL, external: true },
        ]}
        themeSwitch={{ enabled: false }}
        sidebar={{
          footer: <SidebarFooter />,
          banner: (
            <div className="flex items-start justify-between gap-4 border-b border-rule pb-4 md:hidden">
              <div>
                <Wordmark className="text-[1.35rem] text-ink" />
                <p className="label-mono mt-2 text-ink-faint">Documentation</p>
              </div>
              <ThemeToggle size="sm" />
            </div>
          ),
        }}
      >
        {children}
      </DocsLayout>
    </SiteProvider>
  );
}
