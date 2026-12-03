import Link from "next/link";
import { CopyButton } from "@/components/copy-button";
import { SectionLabel } from "@/components/section-label";
import { INSTALL_SCRIPT } from "@/lib/site";

const LINES = INSTALL_SCRIPT.split("\n");
const TAIL_FROM = LINES.findIndex((line) => line.includes("LUDEX_IMAGE"));

const FOLDERS = [
  {
    path: "/data",
    body: "SQLite database and the generated JWT secret. Back this up.",
  },
  {
    path: "/games",
    body: "The archives you own. Mount read-only if you never ingest.",
  },
  {
    path: "/media",
    body: "Cached covers and backgrounds. Rebuildable at any time.",
  },
];

export function Install() {
  return (
    <section id="install" aria-labelledby="install-title" className="band-dark scroll-mt-16">
      <div className="shell py-16 sm:py-20 lg:py-28">
        <SectionLabel
          index="01"
          label="Install"
          meta="Docker 24+ · Compose v2"
          tone="dark"
        />

        <div className="mt-8 grid gap-10 lg:mt-12 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-4">
            <h2 id="install-title" className="section-title section-title--sm text-band-ink">
              One command,
              <br />
              three folders.
            </h2>
            <p className="mt-6 max-w-[42ch] text-[15.5px] leading-[1.6] text-band-ink-muted">
              The server is a single Rust binary with the React UI embedded.
              SQLite is the default database: no Redis, no sidecar, no external
              service to wire up. The container writes to three folders and
              nothing else.
            </p>
            <p className="label-mono mt-6 text-band-ink-faint">
              Runs as uid/gid 1000 · 8080/tcp · no telemetry
            </p>

            <div className="mt-8 space-y-3 text-[13.5px] leading-relaxed">
              <p>
                <Link
                  href="/docs/deployment/docker-and-proxy/"
                  prefetch={false}
                  className="link link--band text-band-ink"
                >
                  Deployment guide
                </Link>{" "}
                <span className="text-band-ink-faint" aria-hidden="true">
                  →
                </span>
              </p>
              <p className="text-band-ink-faint">
                TLS, reverse proxy, systemd and permissions. No Docker? Run the
                bare binary, or let the desktop app host a local library.
              </p>
            </div>
          </div>

          <div className="lg:col-span-8">
            <div className="terminal">
              <div className="terminal__bar">
                <span className="label-mono">Quick start</span>
                <CopyButton text={INSTALL_SCRIPT} label="Copy" />
              </div>
              <pre aria-label="Install commands">
                <code>
                  {LINES.map((line, index) => {
                    const continuation =
                      index > 0 && LINES[index - 1].endsWith("\\");
                    return (
                      <span key={`${index}-${line}`} className="block">
                        <span className="prompt" aria-hidden="true">
                          {continuation ? ">" : "$"}{" "}
                        </span>
                        <span className={index >= TAIL_FROM ? "tail" : "cmd"}>
                          {line}
                        </span>
                      </span>
                    );
                  })}
                </code>
              </pre>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-band-rule px-4 py-3">
                <p className="label-mono text-band-ink-faint">
                  Then open <span className="text-band-ink">http://localhost:8080</span>
                </p>
                <p className="label-mono text-band-ink-faint">Setup · while zero users exist</p>
              </div>
            </div>

            <dl className="mt-8 grid border-t border-band-rule sm:grid-cols-3">
              {FOLDERS.map((folder, index) => (
                <div
                  key={folder.path}
                  className={
                    index === 0
                      ? "py-4 sm:pr-5"
                      : "border-t border-band-rule py-4 sm:border-l sm:border-t-0 sm:px-5 sm:last:pr-0"
                  }
                >
                  <dt className="font-mono text-[12.5px] text-signal">{folder.path}</dt>
                  <dd className="mt-1.5 text-[12.5px] leading-relaxed text-band-ink-muted">
                    {folder.body}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>
    </section>
  );
}
