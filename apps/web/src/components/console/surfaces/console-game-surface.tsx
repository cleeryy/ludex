import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatBytes, formatMinutes, formatYear, stateLabel } from "@/lib/format";
import { t } from "@/lib/i18n";
import { qk } from "@/lib/query-keys";
import type { ControllerProfile, GameDetail, GameSummary, InstalledGame } from "@/lib/types";
import { StageArt } from "@/components/art/stage-art";
import { Glyph } from "@/components/big-picture/glyphs";
import { useInputScope } from "@/components/console/input/input-provider";
import { revealFocus } from "@/components/console/input/focus-scroll";
import { wrapIndex } from "@/components/big-picture/system-zones";
import { OverlayRow } from "@/components/console/ui/Sheet";
import { useMotionPreference } from "@/lib/use-motion-preference";
import {
  GAME_TABS,
  flipFromRect,
  type FlipOrigin,
  type GameTab,
} from "@/components/console/game/game-surface-plan";

export type ConsoleGameTab = GameTab;

const TABS: readonly ConsoleGameTab[] = GAME_TABS;

/** The one control wearing the ring right now (set by the render below). */
const FOCUS_MARK = '[data-focused="true"]';

function tabLabel(tab: ConsoleGameTab): string {
  switch (tab) {
    case "overview":
      return t("Overview");
    case "data":
      return t("Your data");
  }
}

/**
 * Console-native Game surface (`/console/game/:id`) — 2026-12 art direction.
 *
 * The page opens on the game's own key art, full-bleed, with the title at
 * poster scale, one fact line and the one action the install state allows.
 * Below it a hairline tab index and flat sections: no card, no panel, no
 * second header. The art is the page.
 *
 * The scroll and focus contract is unchanged (#audit 2026-12): the actions are
 * the first stop, Down reaches the tab index, and Down again pages the surface
 * to its floor so the bottom facts are reachable with a pad.
 */
export function ConsoleGameSurface({
  game,
  detail,
  installed,
  primaryLabel,
  primaryGlyph,
  onPrimary,
  onOpenProfiles,
  onOpenFolder,
  onBack,
  profile,
  padFamilyName,
  online = true,
  originRect = null,
}: {
  game: GameSummary;
  detail: GameDetail | undefined;
  installed: InstalledGame | undefined;
  primaryLabel: string;
  primaryGlyph: "play" | "install" | "downloads";
  onPrimary: () => void;
  onOpenProfiles: () => void;
  onOpenFolder?: () => void;
  onBack: () => void;
  profile: ControllerProfile;
  padFamilyName: string;
  online?: boolean;
  /** The tile the page FLIPs from; null for a deep link. */
  originRect?: FlipOrigin | null;
}) {
  const [tab, setTab] = useState<ConsoleGameTab>("overview");
  const [focusArea, setFocusArea] = useState<"actions" | "tabs">("actions");
  const [actionIndex, setActionIndex] = useState(0);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsIndex, setDetailsIndex] = useState(0);
  const motionPref = useMotionPreference();

  /**
   * The page is taller than a 720p viewport, and the ring only ever visits two
   * places on it. The scroller is the surface itself; a Down that has nowhere
   * left to send the ring scrolls the page instead, which is how the bottom
   * facts become reachable without a wheel.
   */
  const pageRef = useRef<HTMLElement>(null);

  const stepPage = (direction: 1 | -1) => {
    const page = pageRef.current;
    if (!page) return;
    const max = Math.max(0, page.scrollHeight - page.clientHeight);
    const step = Math.max(1, Math.round(page.clientHeight * 0.5));
    page.scrollTop = Math.min(max, Math.max(0, page.scrollTop + direction * step));
    revealFocus(page.querySelector<HTMLElement>(FOCUS_MARK));
  };

  useEffect(() => {
    revealFocus(pageRef.current?.querySelector<HTMLElement>(FOCUS_MARK) ?? null);
  }, [focusArea, actionIndex, tab]);

  const savesQuery = useQuery({
    queryKey: qk.saves.forGame(game.id),
    queryFn: () => api.listSaves(game.id),
    enabled: tab === "data" && online,
    staleTime: 30_000,
    retry: 0,
  });

  const offlineBlocked = !online && !installed && primaryGlyph !== "downloads";
  // M4.2: round secondaries (controller, details) — no Back button, B is the
  // back. The folder lives in the details sheet, not on the hero.
  const secondaryActions: { id: string; label: string; glyph: "pad" | "bundle"; onClick: () => void }[] = [
    { id: "controller", label: t("Controller"), glyph: "pad", onClick: onOpenProfiles },
    { id: "details", label: t("Details"), glyph: "bundle", onClick: () => setDetailsOpen(true) },
  ];
  const totalActions = 1 + secondaryActions.length;
  const detailRows: { id: string; label: string; detail?: string; onClick: () => void }[] = [
    {
      id: "data",
      label: t("Your data"),
      onClick: () => {
        setTab("data");
        setFocusArea("tabs");
      },
    },
    {
      id: "controller",
      label: t("Controller"),
      detail: `${padFamilyName} · ${profile.name}`,
      onClick: onOpenProfiles,
    },
    ...(installed?.installPath && onOpenFolder
      ? [{ id: "folder", label: t("Open folder"), onClick: onOpenFolder }]
      : []),
    { id: "close", label: t("Close"), onClick: () => undefined },
  ];
  const activateDetail = (index: number) => {
    const row = detailRows[index];
    if (!row) return;
    row.onClick();
    setDetailsOpen(false);
  };

  useInputScope({
    id: "console-game-surface",
    onAction: (action) => {
      if (detailsOpen) {
        if (action === "back" || action === "menu") {
          setDetailsOpen(false);
          return;
        }
        if (action === "confirm") {
          activateDetail(detailsIndex);
          return;
        }
        if (action === "down" || action === "right") {
          setDetailsIndex((current) => Math.min(detailRows.length - 1, current + 1));
        } else if (action === "up" || action === "left") {
          setDetailsIndex((current) => Math.max(0, current - 1));
        }
        return;
      }
      // Pad Y (the `downloads` action) opens the details sheet here (M4.2).
      if (action === "downloads") {
        setDetailsOpen(true);
        setDetailsIndex(0);
        return;
      }
      if (action === "back") {
        onBack();
        return;
      }
      if (action === "prevTab") {
        setTab((current) => TABS[wrapIndex(TABS.indexOf(current), -1, TABS.length)] ?? "overview");
        return;
      }
      if (action === "nextTab") {
        setTab((current) => TABS[wrapIndex(TABS.indexOf(current), 1, TABS.length)] ?? "overview");
        return;
      }
      if (action === "down") {
        if (focusArea === "tabs") stepPage(1);
        else setFocusArea("tabs");
        return;
      }
      if (action === "up") {
        if (focusArea === "tabs") setFocusArea("actions");
        else stepPage(-1);
        return;
      }
      if (action === "left" || action === "right") {
        const delta = action === "left" ? -1 : 1;
        if (focusArea === "tabs") {
          setTab((current) => TABS[wrapIndex(TABS.indexOf(current), delta, TABS.length)] ?? "overview");
        } else {
          setActionIndex((current) => wrapIndex(current, delta, totalActions));
        }
        return;
      }
      if (action === "confirm") {
        if (focusArea === "actions") {
          if (actionIndex === 0) onPrimary();
          else secondaryActions[actionIndex - 1]?.onClick();
        }
      }
    },
    onKey: (event) => {
      if (detailsOpen) {
        if (event.key === "Escape" || event.key === "Backspace") {
          event.preventDefault();
          setDetailsOpen(false);
          return true;
        }
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          activateDetail(detailsIndex);
          return true;
        }
        if (event.key === "ArrowDown" || event.key === "ArrowRight") {
          event.preventDefault();
          setDetailsIndex((current) => Math.min(detailRows.length - 1, current + 1));
          return true;
        }
        if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
          event.preventDefault();
          setDetailsIndex((current) => Math.max(0, current - 1));
          return true;
        }
        return false;
      }
      if (event.key.toLowerCase() === "y") {
        event.preventDefault();
        setDetailsOpen(true);
        setDetailsIndex(0);
        return true;
      }
      if (event.key === "Escape" || event.key === "Backspace") {
        event.preventDefault();
        onBack();
        return true;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (focusArea === "tabs") stepPage(1);
        else setFocusArea("tabs");
        return true;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        if (focusArea === "tabs") setFocusArea("actions");
        else stepPage(-1);
        return true;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const delta = event.key === "ArrowLeft" ? -1 : 1;
        if (focusArea === "tabs") {
          setTab((current) => TABS[wrapIndex(TABS.indexOf(current), delta, TABS.length)] ?? "overview");
        } else {
          setActionIndex((current) => wrapIndex(current, delta, totalActions));
        }
        return true;
      }
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (focusArea === "actions") {
          if (actionIndex === 0) onPrimary();
          else secondaryActions[actionIndex - 1]?.onClick();
        }
        return true;
      }
      return false;
    },
  });

  const year = formatYear(game.releaseDate);
  const playtime = formatMinutes(game.minutesPlayed);
  // One meta line; the install state is the pill below, never a duplicate word.
  const fact = [
    year,
    game.genres[0] ?? null,
    installed && playtime ? `${playtime} ${t("played")}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const flip = originRect
    ? flipFromRect(originRect, {
        width: typeof window === "undefined" ? 1920 : window.innerWidth,
        height: typeof window === "undefined" ? 1080 : window.innerHeight,
      })
    : null;

  return (
    <motion.section
      ref={pageRef}
      className="bp-game relative flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain"
      aria-label={game.title}
      data-console-game={game.id}
      initial={
        motionPref.none
          ? false
          : flip
            ? { x: flip.x, y: flip.y, scale: flip.scale, opacity: 0.55 }
            : false
      }
      animate={{ x: 0, y: 0, scale: 1, opacity: 1 }}
      transition={
        motionPref.reduce
          ? { duration: 0.12 }
          : { type: "spring", visualDuration: 0.4, bounce: 0.1 }
      }
    >
      <header className="bp-game-hero">
        <div className="absolute inset-0">
          <StageArt
            title={game.title}
            artUrl={detail?.backgroundUrl ?? game.backgroundUrl}
            fallbackUrls={[detail?.screenshots?.[0], game.coverUrl]}
          />
        </div>
        <div className="bp-game-hero-scrim" aria-hidden="true" />

        <div className="bp-game-hero-body bp-pad-x">
          <div className="bp-game-copy">
            <h1 className="bp-game-title text-stage-ink">{game.title}</h1>
            <p className="bp-game-fact mt-4 text-stage-ink-2">{fact}</p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={offlineBlocked}
                data-focused={focusArea === "actions" && actionIndex === 0 ? "true" : undefined}
                onPointerEnter={() => {
                  setFocusArea("actions");
                  setActionIndex(0);
                }}
                onClick={onPrimary}
                className={cn(
                  "bp-button inline-flex items-center gap-3 rounded-[var(--bp-radius-object)] px-8 text-bp-body font-semibold",
                  offlineBlocked
                    ? "cursor-not-allowed bg-surface-2 text-ink-3 opacity-60"
                    : "bg-signal text-on-signal",
                )}
              >
                <Glyph name={primaryGlyph} className="size-[calc(var(--bp-u)*28)] shrink-0" />
                <span>{primaryLabel}</span>
              </button>

              {secondaryActions.map((item, idx) => {
                const selected = focusArea === "actions" && actionIndex === idx + 1;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-focused={selected ? "true" : undefined}
                    onPointerEnter={() => {
                      setFocusArea("actions");
                      setActionIndex(idx + 1);
                    }}
                    onClick={item.onClick}
                    aria-label={item.label}
                    className={cn(
                      "bp-button grid size-[calc(var(--bp-u)*48)] place-items-center rounded-full border transition-colors",
                      selected
                        ? "border-signal bg-surface-2/70 text-ink"
                        : "border-sheen/25 bg-stage/30 text-stage-ink-2",
                    )}
                  >
                    <Glyph name={item.glyph} className="size-[calc(var(--bp-u)*24)]" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
            <span className="ms-1 inline-flex items-center gap-2 rounded-full border border-sheen/25 bg-stage/30 px-4 py-2 text-bp-meta text-stage-ink-2">
              <span
                className={cn("size-[calc(var(--bp-u)*8)] rounded-full", installed ? "bg-ok" : "bg-stage-ink-2")}
                aria-hidden="true"
              />
              {installed ? t("Installed") : stateLabel(game.state)}
            </span>
            {offlineBlocked && (
              <p className="mt-3 text-bp-meta text-warn">
                {t("Offline · Connect to the server to install.")}
              </p>
            )}
          </div>
        </div>
      </header>

      <nav className="bp-game-tabs bp-pad-x" aria-label={t("Sections")}>
        {TABS.map((entry) => {
          const active = tab === entry;
          return (
            <button
              key={entry}
              type="button"
              aria-current={active ? "page" : undefined}
              data-focused={focusArea === "tabs" && active ? "true" : undefined}
              onClick={() => {
                setFocusArea("tabs");
                setTab(entry);
              }}
              className={cn("bp-tab shrink-0 px-1 pb-3 pt-4 text-bp-body font-medium", active && "text-ink")}
            >
              {tabLabel(entry)}
            </button>
          );
        })}
      </nav>

      <div className="bp-game-body bp-pad-x">
        {tab === "overview" && (
          <div className="grid gap-x-12 gap-y-8 pb-10 md:grid-cols-[minmax(0,62ch)_minmax(0,1fr)]">
            <div className="flex flex-col gap-6">
              <p className="text-bp-body leading-relaxed text-ink-2">
                {detail?.description || t("No description available.")}
              </p>
            </div>
          </div>
        )}

        {tab === "data" && (
          <div className="max-w-[70ch] pb-10">
            {!online ? (
              <p className="text-bp-body text-ink-2">
                {t("Cloud saves require a connection to the server. Local saves remain on this device.")}
              </p>
            ) : savesQuery.isPending ? (
              <p className="text-bp-body text-ink-3">{t("Loading…")}</p>
            ) : (savesQuery.data?.length ?? 0) === 0 ? (
              <p className="text-bp-body text-ink-2">{t("No cloud saves yet.")}</p>
            ) : (
              <ul className="flex flex-col">
                {(savesQuery.data ?? []).slice(0, 6).map((save) => (
                  <li
                    key={save.id}
                    className="flex items-center justify-between gap-4 border-b border-line py-3 last:border-0"
                  >
                    <span className="truncate text-bp-body text-ink">{save.label || save.fileName}</span>
                    <span className="num shrink-0 text-bp-meta text-ink-3">{formatBytes(save.size)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

      </div>
      {detailsOpen && (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-scrim/70 px-[var(--bp-safe-x)] py-4 sm:items-center"
          role="presentation"
          onClick={() => setDetailsOpen(false)}
        >
          <section
            className="bp-sheet flex max-h-[70dvh] w-full max-w-[520px] flex-col"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="shrink-0 border-b border-line px-5 py-3">
              <h2 className="text-bp-title font-semibold text-ink">{t("Details")}</h2>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto p-2" data-bp-scroll-body="true">
              <ul className="flex flex-col gap-0.5">
                {detailRows.map((row, index) => (
                  <li key={row.id}>
                    <OverlayRow
                      active={index === detailsIndex}
                      onChoose={() => activateDetail(index)}
                      onHighlight={() => setDetailsIndex(index)}
                      label={row.label}
                      detail={row.detail}
                    />
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </div>
      )}
    </motion.section>
  );
}
