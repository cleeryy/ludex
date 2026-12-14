import { assetUrl } from "@/lib/api";
import { cn } from "@/lib/cn";
import { initials } from "@/lib/format";

/**
 * The console's own avatar (M7-B). The desktop `UserAvatar` sizes its initials
 * in CSS pixels (9 px at 26 px), which is below the 10-foot floor; the console
 * draws a 40u square with 24u initials instead. Uploaded avatars render at the
 * same console size.
 */
export function ConsoleAvatar({
  name,
  src,
  className,
}: {
  name: string;
  src: string | null | undefined;
  className?: string;
}) {
  const url = assetUrl(src);
  const box = "size-[calc(var(--bp-u)*40)] shrink-0 rounded-[var(--bp-radius-cover)] border border-line-2";
  if (url) {
    return <img src={url} alt={name} decoding="async" loading="lazy" className={cn(box, "object-cover", className)} />;
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        box,
        "grid place-items-center bg-surface-2 font-mono text-bp-meta text-ink",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
