import { cn } from "@/lib/cn";

/**
 * Wordmark: Archivo 800 with the vermilion square the app uses.
 * Rendered as a span so callers decide whether it is a link.
 */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("wordmark select-none", className)}>
      LUDEX
      <span className="wordmark__dot" aria-hidden="true" />
    </span>
  );
}
