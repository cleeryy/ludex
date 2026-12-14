import { AnimatePresence } from "motion/react";
import { isNative } from "@/lib/native";
import { GamepadDebugPanel } from "@/components/gamepad/gamepad-debug";
import { installBridge } from "@/lib/install";
import { ConsoleGameSurface } from "@/components/console/surfaces/console-game-surface";
import { ConsoleOverlayInputScope } from "@/components/console/input/overlay-scope";
import { consolePathFor  } from "@/components/console/routes/surface";
import { SettingsAbout } from "@/components/console/settings/SettingsAbout";
import { DisplayPreview } from "@/components/console/settings/DisplayPreview";
import { ConsoleVolumeOsd } from "@/components/console/surfaces/console-volume";
import {
  padFamilyLabel } from "@/components/console/controller";
import {
  exitOf,
  transitionOf } from "@/components/console/motion";
import { MotionProbe } from "@/components/console/motion-probe";
import { Backdrop } from "@/components/console/ui/Backdrop";
import {
  consoleRoomAttributes } from "@/theme/console-room";
import { cssVarsFor } from "@/theme/registry";
import { Legend } from "@/components/console/ui/Legend";
import { ConsoleDialogs } from "@/components/console/surfaces/console-dialogs";
import { ConsoleOverlays } from "@/components/console/surfaces/console-overlays";
import { PowerApp } from "@/components/console/power-app";
import { SettingsApp } from "@/components/console/settings-app";
import { StatusStrip } from "@/components/console/ui/StatusStrip";
import { t, tn } from "@/lib/i18n";

/**
 * Console 2.0 shell (#267): the same archive language at ten feet (#141) —
 * shelf, hero, cover grid and compact list — driven by one selection model,
 * one key map and one pad owner. The layout is a device preference
 * (`use-layout.ts`).
 *
 * The shell is mounted by the `/console/*` routes; its surface comes from the
 * URL, so a deep link, a browser Back and an in-shell push all land in the
 * same place. Desktop globals (toasts, update dialog, overlay host) never
 * mount here: errors render on the console's own notice surface.
 */


import { useConsoleShellModel, type ConsoleShellProps } from "./use-console-shell-model";

export function ConsoleShell(props: ConsoleShellProps) {
  const {
    activateSetting,
    activeCount,
    activeProfile,
    appIndex,
    audio,
    backdropArt,
    body,
    cabinet,
    chooseConfirm,
    chooseOverlay,
    choosePower,
    closeOverlay,
    collections,
    collectionsQuery,
    confirm,
    consoleDisplay,
    consoleInputOptions,
    debug,
    debugMotion,
    detail,
    dismissLaunchPlate,
    emit,
    footerContext,
    footerVisible,
    gameOrigin,
    gameSurfaceTarget,
    gamepad,
    haptics,
    installAction,
    installOpen,
    installed,
    instantMotion,
    isFetching,
    isPending,
    launchPlate,
    layout,
    layoutSwitched,
    level,
    motion,
    navRef,
    navigate,
    notifications,
    notificationsQuery,
    onConsoleKey,
    onGamepad,
    online,
    openOverlay,
    overlay,
    overlayIndex,
    padBattery,
    padFamilyName,
    padResolutionNow,
    padSummary,
    pendingPower,
    power,
    profileChoices,
    query,
    reduceMotion,
    room,
    rootRef,
    rows,
    runningGame,
    searchIndex,
    searchInputRef,
    selectSettingsSection,
    selected,
    selectedProfileId,
    serverLabel,
    setAppIndex,
    setInstallOpen,
    setOverlayIndex,
    setPendingPower,
    setQuery,
    setSearchIndex,
    settings,
    settingsRows,
    settingsSection,
    surfaceLabel,
    swapAB,
    titleFor,
    transitions,
    unreadNotifications,
    user,
    version,
  } = useConsoleShellModel(props);
  return (
    <div
      ref={rootRef}
      className="bp-root relative flex h-dvh flex-col overflow-hidden text-ink"
      style={{ ...cssVarsFor(cabinet), ...consoleDisplay.style }}
      {...consoleRoomAttributes(room)}
    >
      {((overlay && overlay !== "downloads") || pendingPower || launchPlate) && (
        <ConsoleOverlayInputScope
          onAction={onGamepad}
          onKey={onConsoleKey}
          options={consoleInputOptions}
        />
      )}
      <div className="grain" aria-hidden="true" />
      <Backdrop
        wall={room.wall}
        room={room.room}
        title={selected?.title ?? ""}
        artUrl={backdropArt}
        mode={
          // The sharp plates are the artwork wall's answer; a room that chose
          // solid or gradient keeps its own canvas.
          room.wall !== "artwork" || gameSurfaceTarget || level.kind === "app"
            ? "wall"
            : layout === "shelf"
              ? "stage"
              : "browse"
        }
      />

      <StatusStrip
        user={user}
        online={online}
        padBattery={padBattery?.level ?? null}
        padCharging={padBattery?.charging ?? false}
        refreshing={!isPending && isFetching}
        unreadNotifications={unreadNotifications}
        label={surfaceLabel}
        onOpenNotifications={() => openOverlay("notifications")}
        onOpenMenu={() => openOverlay("menu")}
      />

      {!online && (
        <div
          role="status"
          data-bp-offline="true"
          className="relative z-20 flex shrink-0 items-center gap-2 border-b border-line bg-surface py-1.5 text-bp-meta text-warn bp-pad-x"
        >
          <span className="bp-dot bg-warn" aria-hidden="true" />
          <span className="truncate">
            {installed.size > 0
              ? t("Offline · {summary}", {
                  summary: tn(
                    installed.size,
                    "1 installed game still plays",
                    "{count} installed games still play",
                  ),
                })
              : t("Offline · Connect to the server to download games.")}
          </span>
        </div>
      )}

      <main className="relative z-10 flex min-h-0 flex-1 flex-col">
        {/*
          #220: two stacking layers, not a remount. The library stays mounted
          under a system app, so a push slides the opaque app screen over it and
          a pop reveals the same selection without rebuilding the covers. The
          library is `inert` while an app owns the ring; the exiting app has
          `pointer-events: none`, so the next press lands on the library at once.
        */}
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            className="absolute inset-0 flex min-h-0 flex-col"
            data-bp-screen="library"
            aria-hidden={level.kind === "app" || Boolean(gameSurfaceTarget) ? true : undefined}
            inert={level.kind === "app" || Boolean(gameSurfaceTarget) ? true : undefined}
          >
            <motion.div
              key={layout}
              className="flex min-h-0 flex-1 flex-col"
              data-bp-layout={layout}
              {...transitionOf("layout", { reduce: reduceMotion, instant: instantMotion })}
              initial={
                layoutSwitched
                  ? transitionOf("layout", { reduce: reduceMotion, instant: instantMotion }).initial
                  : false
              }
            >
              {body}
            </motion.div>
          </div>
          <AnimatePresence initial={false}>
            {gameSurfaceTarget && level.kind === "library" && (
              <motion.div
                key={`game-${gameSurfaceTarget.id}`}
                className="bp-app-screen absolute inset-0 z-10 flex min-h-0 flex-col"
                data-bp-screen="game"
                {...transitionOf("gameDetail", { reduce: reduceMotion, instant: instantMotion })}
                {...exitOf("screenPop", { reduce: reduceMotion, instant: instantMotion })}
              >
                <ConsoleGameSurface
                  game={gameSurfaceTarget}
                  detail={detail.data}
                  installed={installed.get(gameSurfaceTarget.id)}
                  primaryLabel={
                    installed.has(gameSurfaceTarget.id)
                      ? t("Play")
                      : installAction.intent === "open-downloads" || installAction.intent === "resume-install"
                        ? t("Downloads")
                        : isNative()
                          ? t("Install")
                          : t("Download")
                  }
                  primaryGlyph={
                    installed.has(gameSurfaceTarget.id)
                      ? "play"
                      : installAction.intent === "open-downloads" || installAction.intent === "resume-install"
                        ? "downloads"
                        : "install"
                  }
                  onPrimary={confirm}
                  onOpenProfiles={() => openOverlay("profiles")}
                  onOpenFolder={
                    installed.get(gameSurfaceTarget.id)?.installPath
                      ? () => {
                          const path = installed.get(gameSurfaceTarget.id)?.installPath;
                          if (path) void installBridge.openPath(path);
                        }
                      : undefined
                  }
                  onBack={() => {
                    emit("closeGroup");
                    navigate(consolePathFor("library"), { replace: true });
                    window.setTimeout(() => navRef.current.focusSelected(), 0);
                  }}
                  profile={activeProfile}
                  padFamilyName={padFamilyLabel(padFamilyName)}
                  online={online}
                  originRect={gameOrigin}
                />
              </motion.div>
            )}
          </AnimatePresence>
          <AnimatePresence initial={false}>
            {level.kind === "app" && (
              <motion.div
                key={level.id}
                className="bp-app-screen absolute inset-0 z-10 flex min-h-0 flex-col"
                data-bp-screen={level.id}
                {...transitionOf("screenPush", { reduce: reduceMotion, instant: instantMotion })}
                {...exitOf("screenPop", { reduce: reduceMotion, instant: instantMotion })}
              >
                {level.id === "settings" ? (
                  <SettingsApp
                    section={settingsSection}
                    rows={settingsRows}
                    active={appIndex}
                    preview={
                      settingsSection === "display" ? (
                        <DisplayPreview
                          uiScale={consoleDisplay.display.uiScale}
                          underscan={consoleDisplay.display.underscan}
                        />
                      ) : undefined
                    }
                    about={
                      settingsSection === "system" ? (
                        <SettingsAbout
                          version={__APP_VERSION__}
                          serverLabel={serverLabel}
                          accountName={user?.username ?? null}
                          installDir={settings.desktop?.installDir ?? null}
                          libraryDir={
                            settings.desktop?.gamesDir ??
                            settings.desktop?.downloadDir ??
                            null
                          }
                          unavailable={t("Unavailable")}
                        />
                      ) : undefined
                    }
                    focused={!overlay && !pendingPower && !launchPlate}
                    onSelectSection={selectSettingsSection}
                    onHighlight={setAppIndex}
                    onActivate={activateSetting}
                  />
                ) : (
                  <PowerApp
                    actions={power}
                    active={appIndex}
                    focused={!pendingPower && !launchPlate}
                    onHighlight={setAppIndex}
                    onChoose={choosePower}
                  />
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      {footerVisible && (
        <Legend
          layout={layout}
          connected={gamepad.connected}
          family={padFamilyName}
          swapAB={swapAB}
          context={footerContext}
        />
      )}

      <ConsoleVolumeOsd osd={audio.osd} reduceMotion={Boolean(reduceMotion)} />

      <ConsoleOverlays
        overlay={overlay}
        active={overlayIndex}
        onHighlight={setOverlayIndex}
        onChoose={chooseOverlay}
        onClose={() => closeOverlay()}
        layout={layout}
        connected={gamepad.connected}
        family={padFamilyName}
        swapAB={Boolean(swapAB)}
        reduceMotion={Boolean(reduceMotion)}
        instant={instantMotion}
        downloads={activeCount}
        titleFor={titleFor}
        emit={emit}
        online={online}
        notifications={notifications}
        unreadNotifications={unreadNotifications}
        notificationsLoading={notificationsQuery.isPending}
        notificationsError={notificationsQuery.isError ? notificationsQuery.error : null}
        onNotificationsRetry={() => void notificationsQuery.refetch()}
        profileOptions={profileChoices}
        selectedProfileId={selectedProfileId}
        profile={padResolutionNow.profile}
        pad={padSummary}
        haptics={haptics}
        strength={room.haptics}
        searchInputRef={searchInputRef}
        query={query}
        onQuery={setQuery}
        rows={rows}
        searchActive={searchIndex}
        onSearchHighlight={setSearchIndex}
        collections={collections}
        collectionsLoading={collectionsQuery.isPending}
        collectionsError={collectionsQuery.isError ? collectionsQuery.error : null}
        onCollectionsRetry={() => void collectionsQuery.refetch()}
        runningTitle={runningGame?.title ?? null}
      />
      <ConsoleDialogs
        layout={layout}
        connected={gamepad.connected}
        family={padFamilyName}
        swapAB={Boolean(swapAB)}
        reduceMotion={Boolean(reduceMotion)}
        instant={instantMotion}
        launchPlate={launchPlate}
        onDismissPlate={dismissLaunchPlate}
        pendingPower={pendingPower}
        onConfirmPower={chooseConfirm}
        onHighlightPower={(index) => setPendingPower((current) => (current ? { ...current, index } : current))}
        onClosePower={() => setPendingPower(null)}
        installModal={
          installOpen && version && detail.data
            ? { game: detail.data, version }
            : null
        }
        onInstalled={() => {
          setInstallOpen(false);
          openOverlay("downloads");
        }}
        onCloseInstall={() => setInstallOpen(false)}
        emit={emit}
      />

      {debug && <GamepadDebugPanel info={gamepad.debug} />}
      {debugMotion && <MotionProbe transitions={transitions} />}
    </div>
  );
}
