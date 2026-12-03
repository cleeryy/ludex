import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, FolderOpen, RefreshCw } from "lucide-react";
import { isNative, native } from "@/lib/native";
import { errorMessage } from "@/lib/http";
import { formatBytes, formatRelative } from "@/lib/format";
import { useGameSession } from "@/lib/hooks";
import { launchLogHasError, launchLogHint, type LaunchLogHint } from "@/lib/launch-log";
import { useToast } from "@/state/toasts";
import { Button } from "@/components/ui/controls";
import { Select } from "@/components/ui/select";
import { SectionHeader } from "@/components/page";
import { t } from "@/lib/i18n";
import { qk } from "@/lib/query-keys";

/** Lines requested from the desktop (its own cap is 2000). */
const TAIL_LINES = 400;

/** English copy for one known signature. Never a diagnosis, never an action. */
function hintSentence(kind: LaunchLogHint): string {
  switch (kind) {
    case "video-memory":
      return t("The game ran out of video memory. Lower the texture pool or resolution, disable ray tracing, and close other GPU-heavy apps before launching.");
    case "device-lost":
      return t("The graphics driver reset while the game was running. Check the GPU temperature and driver version.");
    case "no-vulkan":
      return t("No usable Vulkan device was found. Check the GPU driver and the selected GPU (PRIME/offload).");
    case "steam-client":
      return t("The game expects a Steam client that is not running in this prefix.");
  }
}

/**
 * #394: the launch log, readable from the game page.
 *
 * `launch.rs` mirrors the compat wrapper into `logs/launch-<game>-<session>.log`
 * (#280). Before this card, a game that died before its first frame (an id Tech
 * "Failed to allocate video memory") only showed "Running" and a generic exit
 * state; the file was on disk and nowhere to read it.
 *
 * The card reads the newest log, offers the other retained sessions, and keeps
 * the view pinned to the bottom while the wrapper appends — unless the reader
 * scrolled up. One neutral sentence sits above the log when the tail carries a
 * known signature or an error-looking line; the raw text is always below it.
 */
export function LaunchLogPanel({ gameId }: { gameId: number }) {
  const desktop = isNative();
  const { push } = useToast();
  const queryClient = useQueryClient();
  const session = useGameSession(gameId);
  const running = Boolean(session.data);
  const [selected, setSelected] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  // Starts pinned; the reader's own scroll decides after that.
  const pinnedRef = useRef(true);

  const logs = useQuery({
    queryKey: qk.launchLogs.forGame(gameId),
    queryFn: () => native.launchLogs(gameId),
    enabled: desktop,
    refetchInterval: running ? 2_000 : false,
    retry: 0,
  });

  const entries = useMemo(() => logs.data ?? [], [logs.data]);
  // The picked session wins while it exists; a pruned file falls back to newest.
  const active = entries.find((entry) => entry.path === selected) ?? entries[0] ?? null;

  const tail = useQuery({
    queryKey: qk.launchLogTail.forPath(active?.path ?? ""),
    queryFn: () => native.launchLogTail(active?.path ?? "", TAIL_LINES),
    enabled: desktop && Boolean(active),
    refetchInterval: running ? 2_000 : false,
    retry: 0,
  });

  const text = tail.data ?? "";
  const hint = useMemo(() => launchLogHint(text), [text]);
  // A known signature already has a sentence; the generic one would repeat it.
  const failed = useMemo(() => !hint && launchLogHasError(text), [hint, text]);

  // Switching session starts at the end again: the reader asked for that log.
  useEffect(() => {
    pinnedRef.current = true;
  }, [active?.path]);

  // Follow the tail unless the reader scrolled up to inspect an earlier line.
  useEffect(() => {
    const node = logRef.current;
    if (!node || !pinnedRef.current) return;
    node.scrollTop = node.scrollHeight;
  }, [text, active?.path]);

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: qk.launchLogs.root });
    void queryClient.invalidateQueries({ queryKey: qk.launchLogTail.root });
  }, [queryClient]);

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text);
      push({ title: t("Launch log copied"), tone: "success" });
    } catch (cause) {
      push({ title: t("Could not copy the launch log"), description: errorMessage(cause), tone: "danger" });
    }
  }, [push, text]);

  const openFolder = useCallback(async () => {
    try {
      await native.openLaunchLogFolder(gameId);
    } catch (cause) {
      push({ title: t("Could not open the launch log folder"), description: errorMessage(cause), tone: "danger" });
    }
  }, [gameId, push]);

  if (!desktop) return null;

  return (
    <section className="min-w-0">
      <SectionHeader
        level={3}
        title={t("Launch log")}
        description={t("What the game printed when Ludex started it")}
        actions={
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="text-ink-2"
              icon={<RefreshCw className="size-3.5" aria-hidden="true" />}
              loading={logs.isFetching || tail.isFetching}
              onClick={refresh}
            >
              {t("Refresh")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-ink-2"
              icon={<Copy className="size-3.5" aria-hidden="true" />}
              disabled={text.length === 0}
              onClick={() => void copy()}
            >
              {t("Copy")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-ink-2"
              icon={<FolderOpen className="size-3.5" aria-hidden="true" />}
              onClick={() => void openFolder()}
            >
              {t("Open folder")}
            </Button>
          </div>
        }
      />
      <div className="border-t border-line pt-4">
        {logs.isPending ? (
          <p className="text-label text-ink-3">{t("Checking for launch logs…")}</p>
        ) : entries.length === 0 || !active ? (
          <p className="text-label text-ink-3">{t("No launch log for this game yet.")}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-mono text-meta text-ink-2">{active.name}</p>
                <p className="mt-0.5 text-micro text-ink-3">
                  {formatRelative(active.modified)} · {formatBytes(active.size)}
                </p>
              </div>
              {entries.length > 1 && (
                <div className="w-[220px] max-w-full">
                  <Select
                    value={active.path}
                    onChange={setSelected}
                    label={t("Launch session")}
                    placeholder={t("Newest session")}
                    options={entries.map((entry) => ({
                      value: entry.path,
                      label: formatRelative(entry.modified),
                      hint: formatBytes(entry.size),
                    }))}
                  />
                </div>
              )}
            </div>

            {(hint || failed) && (
              <p className="mt-3 max-w-[80ch] text-label leading-relaxed text-ink-2">
                {hint
                  ? hintSentence(hint)
                  : t("The game reported an error — the last lines are below.")}
              </p>
            )}

            <div className="mt-3 overflow-hidden rounded-[var(--r-sm)] border border-line bg-bg-deep">
              <div
                ref={logRef}
                role="log"
                aria-live="off"
                aria-label={t("Launch log output")}
                tabIndex={0}
                onScroll={(event) => {
                  const node = event.currentTarget;
                  pinnedRef.current =
                    node.scrollHeight - node.scrollTop - node.clientHeight < 48;
                }}
                className="max-h-[320px] overflow-y-auto px-3 py-2 font-mono text-meta leading-relaxed text-ink-2"
              >
                {text.length > 0 ? (
                  <pre className="whitespace-pre-wrap break-words">{text}</pre>
                ) : (
                  <p className="text-ink-3">
                    {tail.isPending ? t("Reading the log…") : t("The log is empty.")}
                  </p>
                )}
              </div>
            </div>
            {tail.isError && (
              <p className="mt-2 text-meta text-danger">{errorMessage(tail.error)}</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
