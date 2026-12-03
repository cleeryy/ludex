"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LUDEX_VERSION, GITHUB_URL } from "@/lib/site";

const ITEMS = [
  { index: "01", label: "Install", href: "/#install" },
  { index: "02", label: "Surfaces", href: "/#surfaces" },
  { index: "03", label: "Why Ludex", href: "/#why" },
  { index: "04", label: "What's inside", href: "/#features" },
  { index: "05", label: "Download", href: "/#download" },
  { index: "06", label: "Documentation", href: "/docs/" },
];

export function MobileMenu() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="lg:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="site-mobile-menu"
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((value) => !value)}
        className="flex h-10 w-10 items-center justify-center border border-rule-strong text-ink transition-colors hover:border-signal hover:text-signal-deep"
      >
        <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
          {open ? (
            <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.4" />
          ) : (
            <path d="M2 4.5h12M2 11.5h12" stroke="currentColor" strokeWidth="1.4" />
          )}
        </svg>
      </button>

      {open ? (
        <div
          id="site-mobile-menu"
          className="fixed inset-x-0 top-[60px] z-40 flex h-[calc(100dvh-60px)] flex-col justify-between overflow-y-auto border-t border-rule-strong bg-surface px-5 pb-6 pt-4"
        >
          <nav aria-label="Mobile">
            <ul>
              {ITEMS.map((item) => (
                <li key={item.href} className="border-b border-rule">
                  <Link
                    href={item.href}
                    prefetch={false}
                    onClick={() => setOpen(false)}
                    className="flex items-baseline gap-4 py-4 text-[1.85rem] font-semibold tracking-[-0.03em]"
                  >
                    <span className="label-mono w-7 shrink-0 text-ink-faint">{item.index}</span>
                    <span>{item.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="mt-10">
            <Link
              href="/#download"
              onClick={() => setOpen(false)}
              className="btn btn--primary w-full"
            >
              Download Ludex
            </Link>
            <div className="mt-4 flex items-center justify-between">
              <span className="label-mono text-ink-faint">
                v{LUDEX_VERSION} · AGPL-3.0
              </span>
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noreferrer"
                className="label-mono text-ink underline decoration-signal underline-offset-4"
              >
                GitHub ↗
              </a>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
