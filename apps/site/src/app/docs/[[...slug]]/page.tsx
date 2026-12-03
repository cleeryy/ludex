import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DocsBody, DocsPage, DocsTitle } from "fumadocs-ui/page";
import defaultMdxComponents from "fumadocs-ui/mdx";
import { source } from "@/lib/source";
import { SITE_URL } from "@/lib/site";

const STARTERS = [
  {
    index: "01",
    label: "Server",
    title: "Install the server",
    href: "/docs/getting-started/install/",
  },
  {
    index: "02",
    label: "Desktop",
    title: "Install the app",
    href: "/docs/getting-started/desktop-install/",
  },
  {
    index: "03",
    label: "Library",
    title: "Add your first library",
    href: "/docs/getting-started/first-library/",
  },
];

function DocsStart() {
  return (
    <div className="not-prose mb-10 mt-5 grid gap-px border border-rule-strong bg-rule-strong sm:grid-cols-3">
      {STARTERS.map((starter) => (
        <Link
          key={starter.href}
          href={starter.href}
          className="group bg-surface p-4 transition-colors hover:bg-surface-raised"
        >
          <span className="label-mono text-ink-faint">
            <span className="text-signal-deep">{starter.index}</span> / {starter.label}
          </span>
          <span className="mt-3 flex items-start justify-between gap-4">
            <span className="font-display text-[1.05rem] font-bold leading-tight tracking-[-0.02em] text-ink">
              {starter.title}
            </span>
            <span
              className="text-ink-faint transition-transform group-hover:translate-x-1 group-hover:text-signal-deep"
              aria-hidden="true"
            >
              →
            </span>
          </span>
        </Link>
      ))}
    </div>
  );
}

export default async function Page(props: {
  params: Promise<{ slug?: string[] }>;
}) {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  const MDX = page.data.body;
  const isIndex = !params.slug?.length;

  return (
    <DocsPage toc={page.data.toc} full={page.data.full}>
      <DocsTitle>{page.data.title}</DocsTitle>
      <DocsBody>
        {isIndex ? <DocsStart /> : null}
        <MDX components={{ ...defaultMdxComponents }} />
      </DocsBody>
    </DocsPage>
  );
}

export async function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata(props: {
  params: Promise<{ slug?: string[] }>;
}): Promise<Metadata> {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  const slugPath = params.slug?.length ? `/docs/${params.slug.join("/")}/` : "/docs/";

  return {
    title: page.data.title,
    description: page.data.description,
    alternates: {
      canonical: `${SITE_URL}${slugPath}`,
    },
  };
}
