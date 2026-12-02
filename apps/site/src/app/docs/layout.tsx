import type { ReactNode } from "react";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { SiteProvider } from "@/components/provider";
import { Wordmark } from "@/components/wordmark";
import { source } from "@/lib/source";
import { CHANGELOG_URL, GITHUB_URL, LUDEX_VERSION } from "@/lib/site";

function SidebarFooter() {
  return (
    <div className="mt-2 border-t border-rule pt-4">
      <p className="label-mono text-ink">Ludex v{LUDEX_VERSION}</p>
      <p className="mt-2 text-[11.5px] leading-relaxed text-ink-3">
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
            <div className="border-b border-rule pb-4 md:hidden">
              <Wordmark className="text-[1.35rem] text-ink" />
              <p className="label-mono mt-2 text-ink-3">Documentation</p>
            </div>
          ),
        }}
      >
        {children}
      </DocsLayout>
    </SiteProvider>
  );
}
