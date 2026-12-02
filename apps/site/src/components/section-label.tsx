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
        dark ? "border-cream/30" : "border-ink",
        className,
      )}
    >
      <p className={cn("label-mono", dark ? "text-cream" : "text-ink")}>
        <span className={dark ? "text-signal" : "text-signal-deep"}>{index}</span>
        <span className={cn("mx-2", dark ? "text-cream-2" : "text-ink-3")} aria-hidden="true">
          /
        </span>
        {label}
      </p>
      {meta ? (
        <p className={cn("label-mono text-right", dark ? "text-cream-2" : "text-ink-3")}>
          {meta}
        </p>
      ) : null}
    </div>
  );
}
