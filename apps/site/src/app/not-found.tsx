import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="flex-1">
        <div className="shell py-16 sm:py-24">
          <div className="grid gap-10 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <p className="label-mono border-b border-ink pb-3 text-ink">
                <span className="text-signal-deep">404</span>
                <span className="mx-2 text-ink-3" aria-hidden="true">
                  /
                </span>
                No such shelf
              </p>
              <p
                className="display mt-6 text-[clamp(6rem,18vw,13rem)] leading-[0.75] text-paper-3"
                aria-hidden="true"
              >
                404
              </p>
              <h1 className="display-tight mt-4 text-[2.4rem] text-ink sm:text-[3rem]">
                This shelf is empty.
              </h1>
              <p className="mt-4 max-w-[46ch] text-[15px] leading-[1.6] text-ink-2">
                The page you asked for is not on this site. The library, the
                documentation and the downloads are.
              </p>
              <div className="mt-7 flex flex-col gap-2.5 sm:flex-row">
                <Link href="/" className="btn btn--primary">
                  Back to the library
                </Link>
                <Link href="/docs/" className="btn btn--outline">
                  Browse docs
                </Link>
              </div>
            </div>

            <aside className="border-t border-ink pt-4 lg:col-span-4 lg:col-start-9">
              <p className="label-mono text-ink-3">Common routes</p>
              <ul className="mt-3 space-y-3 text-[14px]">
                <li className="flex justify-between gap-4 border-b border-rule pb-3">
                  <Link href="/docs/getting-started/install/" className="link">
                    Install the server
                  </Link>
                  <span className="label-mono text-ink-3">01</span>
                </li>
                <li className="flex justify-between gap-4 border-b border-rule pb-3">
                  <Link href="/docs/deployment/docker-and-proxy/" className="link">
                    Deployment
                  </Link>
                  <span className="label-mono text-ink-3">02</span>
                </li>
                <li className="flex justify-between gap-4 border-b border-rule pb-3">
                  <Link href="/docs/security/overview/" className="link">
                    Security model
                  </Link>
                  <span className="label-mono text-ink-3">03</span>
                </li>
                <li className="flex justify-between gap-4">
                  <Link href="/#download" className="link">
                    Downloads
                  </Link>
                  <span className="label-mono text-ink-3">04</span>
                </li>
              </ul>
            </aside>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
