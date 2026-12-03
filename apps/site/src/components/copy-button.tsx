"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";

type CopyButtonProps = {
  text: string;
  label?: string;
  tone?: "dark" | "light";
  className?: string;
};

export function CopyButton({
  text,
  label = "Copy",
  tone = "dark",
  className,
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-live="polite"
      className={cn(
        "label-mono inline-flex h-7 items-center border px-2.5 transition-colors",
        tone === "dark"
          ? "border-band-rule text-band-ink-muted hover:border-signal hover:text-signal"
          : "border-rule-strong/30 text-ink-muted hover:border-rule-strong hover:text-ink",
        className,
      )}
    >
      {copied ? "Copied" : label}
    </button>
  );
}
