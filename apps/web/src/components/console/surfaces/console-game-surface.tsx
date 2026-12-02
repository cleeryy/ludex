import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatBytes, formatMinutes, formatYear, stateLabel } from "@/lib/format";
import { t } from "@/lib/i18n";
import { qk } from "@/lib/query-keys";
import type { ControllerProfile, GameDetail, GameSummary, InstalledGame } from "@/lib/types";
import { ArtPlate, GameCover } from "@/components/art/cover";
import { StageArt } from "@/components/art/stage-art";
import { Glyph } from "@/components/big-picture/glyphs";
import { useInputScope } from "@/components/console/input/input-provider";
import { revealFocus } from "@/components/console/input/focus-scroll";
import { wrapIndex } from "@/components/big-picture/system-zones";

export type ConsoleGameTab = "overview" | "saves" | "artwork" | "controller";

const TABS: readonly ConsoleGameTab[] = ["overview", "saves", "artwork", "controller"];

/** The one control wearing the ring right now (set by the render below). */
const FOCUS_MARK = "[data-gamepad-focus='true']";

function tabLabel(tab: ConsoleGameTab): string {
  switch (tab) {
    case "overview":
      return t("Overview");
    case "saves":
      return t("Saves");
    case "artwork":
      return t("Artwork");
    case "controller":
      return t("Controller");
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
}) {
  const [tab, setTab] = useState<ConsoleGameTab>("overview");
  const [focusArea, setFocusArea] = useState<"actions" | "tabs">("actions");
  const [actionIndex, setActionIndex] = useState(0);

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
    enabled: tab === "saves" && online,
    staleTime: 30_000,
    retry: 0,
  });

  const offlineBlocked = !online && !installed && primaryGlyph !== "downloads";
  const secondaryActions: { id: string; label: string; onClick: () => void }[] = [
    ...(installed && onOpenFolder
      ? [{ id: "folder", label: t("Open folder"), onClick: onOpenFolder }]
      : []),
    { id: "controller", label: t("Controller"), onClick: onOpenProfiles },
    { id: "back", label: t("Back"), onClick: onBack },
  ];
  const totalActions = 1 + secondaryActions.length;

  useInputScope({
    id: "console-game-surface",
    onAction: (action) => {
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
        } else if (tab === "controller") {
          onOpenProfiles();
        }
      }
    },
    onKey: (event) => {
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
        } else if (tab === "controller") {
          onOpenProfiles();
        }
        return true;
      }
      return false;
    },
  });

  const year = formatYear(game.releaseDate);
  const playtime = formatMinutes(game.minutesPlayed);
  const version = detail?.versions[0];
  const fact = [
    installed ? t("Installed") : stateLabel(game.state),
    year,
    game.genres[0] ?? null,
    installed && playtime ? `${playtime} ${t("played")}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <section
      ref={pageRef}
      className="bp-game relative flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain"
      aria-label={game.title}
      data-console-game={game.id}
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
                data-gamepad-focus={focusArea === "actions" && actionIndex === 0 ? "true" : undefined}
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
                    data-gamepad-focus={selected ? "true" : undefined}
                    onPointerEnter={() => {
                      setFocusArea("actions");
                      setActionIndex(idx + 1);
                    }}
                    onClick={item.onClick}
                    className={cn(
                      "bp-button inline-flex items-center gap-2 rounded-[var(--bp-radius-object)] border px-6 text-bp-body font-medium transition-colors",
                      selected
                        ? "border-signal bg-surface-2/70 text-ink"
                        : "border-sheen/25 bg-stage/30 text-stage-ink-2",
                    )}
                  >
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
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
              data-gamepad-focus={focusArea === "tabs" && active ? "true" : undefined}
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
              {installed?.installPath && (
                <p className="text-bp-meta text-ink-3">
                  {t("Install folder")}: <span className="num text-ink-2">{installed.installPath}</span>
                </p>
              )}
            </div>
            <dl className="grid w-full max-w-[calc(var(--bp-u)*760)] grid-cols-2 gap-x-10 gap-y-1 justify-self-start self-start">
              {[
                { label: t("Version"), value: version?.version ?? "—" },
                { label: t("Size"), value: formatBytes(version?.size ?? game.totalSize) },
                { label: t("Genres"), value: game.genres.join(", ") || "—" },
                { label: t("Players"), value: String(game.maxPlayers ?? 1) },
              ].map((row) => (
                <div
                  key={row.label}
                  className="flex flex-col gap-1 border-b border-line pb-2"
                >
                  <dt className="text-bp-meta text-ink-3">{row.label}</dt>
                  <dd className="num text-bp-body leading-snug text-ink-2">{row.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        {tab === "saves" && (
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

        {tab === "artwork" && (
          <div className="flex flex-col gap-8 pb-10">
            <div className="flex flex-wrap items-center gap-6">
              <div className="w-[calc(var(--bp-u)*150)] shrink-0">
                <GameCover title={game.title} coverUrl={game.coverUrl} showType={false} />
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                <p className="text-bp-title font-semibold text-ink">{game.title}</p>
                <p className="text-bp-meta text-ink-2">
                  {game.coverUrl
                    ? t("Poster artwork is synced from the library server.")
                    : t("Using the generated Ludex archive plate.")}
                </p>
              </div>
            </div>
            {(detail?.screenshots?.length ?? 0) > 0 && (
              <div className="grid gap-4 sm:grid-cols-2">
                {detail!.screenshots
                  .filter((shot) => !shot.startsWith("demo://"))
                  .slice(0, 4)
                  .map((shot, idx) => (
                    <div
                      key={`${shot}-${idx}`}
                      className="aspect-video overflow-hidden rounded-[var(--bp-radius-object)] border border-line bg-bg-deep"
                    >
                      <ArtPlate title={game.title} artUrl={shot} className="h-full w-full" />
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}

        {tab === "controller" && (
          <div className="flex flex-wrap items-center justify-between gap-6 pb-10">
            <div>
              <p className="text-bp-title font-semibold text-ink">{profile.name}</p>
              <p className="mt-1 text-bp-meta text-ink-2">{padFamilyName}</p>
            </div>
            <button
              type="button"
              onClick={onOpenProfiles}
              className="bp-button inline-flex items-center gap-2 rounded-[var(--bp-radius-object)] border border-line-2 bg-surface-2 px-5 text-bp-body font-medium text-ink"
            >
              <Glyph name="pad" className="size-[calc(var(--bp-u)*24)]" />
              <span>{t("Controller profile")}</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
