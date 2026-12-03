import { cn } from "@/lib/cn";

type SectionLabelProps = {
  index: string;
  label: string;
  meta?: string;
  tone?: "light" | "dark";
  className?: string;
};

export function SectionLabel({
  index,
  label,
  meta,
  tone = "light",
  className,
}: SectionLabelProps) {
  const dark = tone === "dark";
  return (
    <div
      className={cn(
        "flex items-baseline justify-between gap-4 border-b pb-3",
        dark ? "border-band-rule-strong" : "border-rule-strong",
        className,
      )}
    >
      <p className={cn("label-mono", dark ? "text-band-ink" : "text-ink")}>
        <span className={dark ? "text-signal" : "text-signal-deep"}>{index}</span>
        <span className={cn("mx-2", dark ? "text-band-ink-muted" : "text-ink-faint")} aria-hidden="true">
          /
        </span>
        {label}
      </p>
      {meta ? (
        <p className={cn("label-mono text-right", dark ? "text-band-ink-muted" : "text-ink-faint")}>
          {meta}
        </p>
      ) : null}
    </div>
  );
}
