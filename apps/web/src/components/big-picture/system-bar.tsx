import { useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/cn";
import { formatPercent } from "@/lib/format";
import { t, useI18n } from "@/lib/i18n";
import type { User } from "@/lib/types";
import { useActiveCount, useQueueSummary } from "@/state/downloads";
import { Monogram } from "@/components/brand";
import { UserAvatar } from "@/components/community/user-avatar";
import { reveal } from "./entrance";
import { Glyph } from "./glyphs";
import { BOOT_DELAY, BOOT_DURATION } from "./motion";

/* --------------------------------------------------------------------------
   The console status strip (2026-12 redesign).

   Big Picture's top strip is not a navigation bar: it is status and utilities,
   drawn over the content, and it never takes the focus ring. So this bar carries
   the monogram, a quiet working state, the queue, the network, the pad battery,
   the clock and the account badge — and nothing else.

   What is deliberately absent: the wordmark (a second brand mark in the same
   corner), the server label / IP, "Console mode", the pad family and profile
   name, the version. The shell shows state, not plumbing.
   -------------------------------------------------------------------------- */

export interface SystemBarProps {
  user: User | null;
  online: boolean;
  padBattery: number | null;
  padCharging: boolean;
  downloads?: number;
  downloadsPercent?: number | null;
  refreshing: boolean;
  unreadNotifications?: number;
  onOpenNotifications?: () => void;
  /** Pointer path to the system menu; the strip itself never takes the ring. */
  onOpenMenu?: () => void;
}

/** The clock lands on the next minute boundary instead of drifting by 30 s. */
function useMinuteClock(intl: string): { label: string; iso: string } {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      const untilNextMinute = 60_000 - (Date.now() % 60_000);
      timer = window.setTimeout(() => {
        setNow(new Date());
        schedule();
      }, untilNextMinute + 40);
    };
    schedule();
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);
  return useMemo(
    () => ({
      label: new Intl.DateTimeFormat(intl, { hour: "2-digit", minute: "2-digit" }).format(now),
      iso: now.toISOString(),
    }),
    [intl, now],
  );
}

function Slot({
  children,
  className,
  title,
}: {
  children: React.ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <div
      title={title}
      className={cn(
        "flex min-w-0 shrink-0 items-center gap-2 px-3 text-bp-meta text-ink-3",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function SystemBar({
  user,
  online,
  padBattery,
  padCharging,
  downloads: downloadsProp,
  downloadsPercent: downloadsPercentProp,
  refreshing,
  unreadNotifications = 0,
  onOpenNotifications,
  onOpenMenu,
}: SystemBarProps) {
  const { meta } = useI18n();
  const clock = useMinuteClock(meta.intl);
  const name = user?.username ?? null;
  const reduceMotion = useReducedMotion();
  // #267: the bar subscribes to the two numbers it prints instead of receiving
  // them from the shell. A progress tick repaints this strip only, never the
  // rail, the stage or the overlays.
  const liveCount = useActiveCount();
  const liveSummary = useQueueSummary();
  const downloads = downloadsProp ?? liveCount;
  const downloadsPercent = downloadsPercentProp ?? liveSummary.percent;

  return (
    <motion.header
      aria-label={t("Status")}
      data-bp-bleed-top="true"
      className="relative z-20 flex shrink-0 items-stretch overflow-hidden border-b bp-chrome bp-pad-x"
      {...reveal(reduceMotion, { y: 6, delay: BOOT_DELAY.bar, duration: BOOT_DURATION })}
    >
      <div className="flex min-w-0 shrink items-center gap-3">
        {onOpenMenu ? (
          <button
            type="button"
            tabIndex={-1}
            onClick={onOpenMenu}
            aria-label={t("Menu")}
            title={t("Menu")}
            className="flex items-center text-ink transition-opacity hover:opacity-80"
          >
            <Monogram size={28} className="h-[calc(var(--bp-u)*28)] w-auto" />
          </button>
        ) : (
          <Monogram size={28} className="h-[calc(var(--bp-u)*28)] w-auto text-ink" />
        )}
        {refreshing && (
          <span role="status" className="flex items-center gap-1.5 text-bp-meta text-ink-3">
            <span className="bp-dot animate-pulse motion-reduce:animate-none" aria-hidden="true" />
            <span className="truncate">{t("Refreshing")}</span>
          </span>
        )}
      </div>

      <div className="ms-auto flex min-w-0 shrink-0 items-stretch divide-x divide-line">
        {downloads > 0 && (
          <Slot className="hidden sm:flex" title={t("{count} downloading", { count: downloads })}>
            <Glyph name="downloads" className="size-[calc(var(--bp-u)*20)] text-signal-text" />
            <span className="num text-ink-2">{downloads}</span>
            {downloadsPercent !== null && (
              <span className="num min-w-[4ch] text-end text-ink-3">
                {formatPercent(downloadsPercent)}
              </span>
            )}
          </Slot>
        )}

        <Slot
          className={cn("hidden sm:flex", !online && "text-warn")}
          title={online ? t("Online") : t("Offline")}
        >
          <span className={cn("bp-dot", online ? "bg-ok" : "bg-warn")} aria-hidden="true" />
        </Slot>

        {padBattery !== null && (
          <Slot className="hidden md:flex" title={t("Controller battery")}>
            <span className="num text-ink-2">{padBattery}%</span>
            {padCharging && <Glyph name="check" className="size-[calc(var(--bp-u)*18)]" />}
          </Slot>
        )}

        <Slot className="min-w-[7ch] justify-end">
          <time dateTime={clock.iso} aria-live="off" className="num text-bp-meta text-ink-2">
            {clock.label}
          </time>
        </Slot>

        {name && (
          <Slot className="max-w-[30ch]" title={t("Signed in as {name}", { name })}>
            {onOpenNotifications ? (
              <button
                type="button"
                tabIndex={-1}
                onClick={onOpenNotifications}
                aria-label={
                  unreadNotifications > 0
                    ? t("Notifications ({count} unread)", { count: unreadNotifications })
                    : t("Notifications")
                }
                className="flex min-w-0 items-center text-start text-ink-2 transition-colors hover:text-ink"
              >
                <span className="relative shrink-0">
                  <UserAvatar name={name} src={user?.avatarUrl} size={22} />
                  {unreadNotifications > 0 && (
                    <span className="bp-dot absolute -end-1 -top-1" aria-hidden="true" />
                  )}
                </span>
              </button>
            ) : (
              <UserAvatar name={name} src={user?.avatarUrl} size={22} />
            )}
          </Slot>
        )}
      </div>
    </motion.header>
  );
}
