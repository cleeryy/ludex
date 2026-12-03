import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Archive,
  Cloud,
  CloudOff,
  Download,
  FileArchive,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api, USING_MOCKS } from "@/lib/api";
import {
  CLOUD_SAVES_DESKTOP_ONLY,
  cloudSaveReasonText,
  cloudSaves,
  cloudSavesAvailable,
  retryDelayMs,
  shortDeviceId,
  shouldAutoDetect,
  shouldToastFailure,
} from "@/lib/cloud-saves";
import { installBridge } from "@/lib/install";
import { errorMessage } from "@/lib/http";
import { cn } from "@/lib/cn";
import { formatBytes, formatDate, formatPercent } from "@/lib/format";
import type {
  CloudSaveCandidateStatus,
  CloudSaveStatus,
  SaveConflictPolicy,
  SaveSnapshot,
} from "@/lib/types";
import { useToast } from "@/state/toasts";
import { useAuth } from "@/state/auth";
import { Button, IconButton, Input, Progress, Skeleton, Switch } from "@/components/ui/controls";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { EmptyState, SectionHeader } from "@/components/page";
import { t, tn } from "@/lib/i18n";
import { qk } from "@/lib/query-keys";
import { MySavesPanel } from "@/components/game/my-saves";

const MAX_SAVE_BYTES = 2 * 1024 ** 3;

/**
 * Per-user save snapshots plus automatic sync (#108).
 *
 * Manual upload/download works in the browser. Automation reads and writes
 * save files on this machine, so the browser build explains that it needs the
 * desktop app instead of pretending to sync.
 */
export function CloudSavesPanel({
  gameId,
  title,
  installed,
}: {
  gameId: number;
  title: string;
  installed: boolean;
}) {
  const { push } = useToast();
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const native = cloudSavesAvailable();
  const saves = useQuery({
    queryKey: qk.saves.forGame(gameId),
    queryFn: () => api.listSaves(gameId),
  });
  // #159: one bounded request per page open, no polling, no retry loop. A slow
  // or failed status only affects this panel; the game page already rendered.
  const cloud = useQuery({
    queryKey: qk.cloudSaveStatus.forGame(gameId),
    queryFn: () => cloudSaves.status(gameId),
    enabled: native,
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const status = cloud.data ?? null;

  const [composerOpen, setComposerOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [label, setLabel] = useState("");
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<{ loaded: number; total: number } | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SaveSnapshot | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [toggling, setToggling] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [conflictBusy, setConflictBusy] = useState<"remote" | "keep_local" | null>(null);
  const [policyBusy, setPolicyBusy] = useState(false);
  const [searching, setSearching] = useState(false);
  const [retryBlocked, setRetryBlocked] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [chooseTarget, setChooseTarget] = useState<string | null>(null);
  const [choosePath, setChoosePath] = useState("");
  const [choosing, setChoosing] = useState(false);

  const fileInput = useRef<HTMLInputElement>(null);
  const labelInput = useRef<HTMLInputElement>(null);
  const autoDetected = useRef(false);
  const retryFailures = useRef(0);
  const retryTimer = useRef<number | null>(null);
  const toastedError = useRef<string | null>(null);

  const rows = [...(saves.data ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const pct = progress && progress.total > 0 ? Math.min(100, (progress.loaded / progress.total) * 100) : null;
  const conflict = status?.conflict ?? null;
  // #180: one automatic list instead of a confirmation step. Save paths that
  // already exist are shown as "saving" even when no candidate row remains.
  const autoFolders = status
    ? [
        ...status.candidates.map((candidate) => {
          const saved = status.paths.find((path) => path.path === candidate.path);
          return {
            path: candidate.path,
            status: saved ? ("saving" as CloudSaveCandidateStatus) : candidate.status,
            reason: saved ? null : candidate.reason,
            primary: saved ? saved.primary : candidate.primary,
            sizeBytes: saved ? saved.sizeBytes : candidate.sizeBytes,
            editable: true,
          };
        }),
        ...status.paths
          .filter((path) => !status.candidates.some((candidate) => candidate.path === path.path))
          .map((path) => ({
            path: path.path,
            status: "saving" as CloudSaveCandidateStatus,
            reason: null,
            primary: path.primary,
            sizeBytes: path.sizeBytes,
            editable: false,
          })),
      ]
    : [];

  const openChoose = (path: string) => {
    setChooseTarget(path);
    setChoosePath(path);
  };

  const chooseAnother = async () => {
    if (!chooseTarget || choosing) return;
    setChoosing(true);
    try {
      await installBridge.confirmSaveCandidate(gameId, chooseTarget, choosePath.trim() || null);
      await invalidateStatus();
      push({
        title: t("Save folder updated"),
        description: t("The folder is archived automatically after each session."),
        tone: "success",
      });
      setChooseTarget(null);
    } catch (cause) {
      push({
        title: t("Could not use this save folder"),
        description: errorMessage(cause),
        tone: "danger",
      });
    } finally {
      setChoosing(false);
    }
  };

  useEffect(() => {
    if (conflict) setConflictOpen(true);
  }, [conflict?.remoteSha256, conflict?.remoteCreatedAt]);

  // Reflect post-session uploads while the page stays open.
  useEffect(() => {
    if (!native) return;
    let cancelled = false;
    const unlisteners: Array<() => void> = [];
    const refresh = (id: number) => {
      if (id === gameId) {
        void queryClient.invalidateQueries({ queryKey: qk.cloudSaveStatus.forGame(gameId) });
      }
    };
    void Promise.all([
      cloudSaves.onSynced(refresh),
      cloudSaves.onPending(refresh),
      cloudSaves.onDetected(refresh),
      cloudSaves.onAuthRequired(refresh),
    ]).then((offs) => {
      if (cancelled) offs.forEach((off) => off());
      else unlisteners.push(...offs);
    });
    return () => {
      cancelled = true;
      unlisteners.forEach((off) => off());
    };
  }, [native, gameId]);

  // #158: a fresh game (or one whose saves did not exist yet) gets one
  // automatic detection per mount. The guard ref and `shouldAutoDetect`
  // (10 minute freshness) keep this from turning into a polling loop.
  useEffect(() => {
    if (!native || !installed || !status || autoDetected.current) return;
    if (!shouldAutoDetect(status)) return;
    autoDetected.current = true;
    let cancelled = false;
    setSearching(true);
    void cloudSaves
      .detect(gameId)
      .then(() => queryClient.invalidateQueries({ queryKey: qk.cloudSaveStatus.forGame(gameId) }))
      .catch((cause) => {
        // The panel already explains the missing paths; a detection failure is
        // not worth a second toast.
        console.debug("save detection failed", cause);
      })
      .finally(() => {
        if (!cancelled) setSearching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [native, installed, status, gameId]);

  // At most one error toast per failure streak (#159).
  useEffect(() => {
    if (!cloud.isError) {
      toastedError.current = null;
      return;
    }
    const key = errorMessage(cloud.error);
    if (shouldToastFailure(toastedError.current, key)) {
      toastedError.current = key;
      push({ title: t("Cloud save status did not load"), description: key, tone: "danger" });
    }
  }, [cloud.isError, cloud.error]);

  useEffect(() => {
    if (cloud.isSuccess) retryFailures.current = 0;
  }, [cloud.isSuccess]);

  useEffect(
    () => () => {
      if (retryTimer.current !== null) window.clearTimeout(retryTimer.current);
    },
    [],
  );

  const invalidate = () => queryClient.invalidateQueries({ queryKey: qk.saves.forGame(gameId) });
  const invalidateStatus = () => queryClient.invalidateQueries({ queryKey: qk.cloudSaveStatus.forGame(gameId) });

  // Manual retry is rate-limited: a slow server or a failing command must not
  // be hammered by repeated clicks (#159).
  const retryStatus = () => {
    if (retryBlocked) return;
    const delay = retryDelayMs(retryFailures.current + 1);
    retryFailures.current += 1;
    void cloud.refetch();
    if (delay > 0) {
      setRetryBlocked(true);
      retryTimer.current = window.setTimeout(() => setRetryBlocked(false), delay);
    }
  };

  // A rejected session is one action, never a retry loop: drop the webview
  // token, then the login screen signs in and `adoptSession` writes the fresh
  // token to the desktop copy the sync engine reads.
  const reauthenticate = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
      navigate("/login", { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  const resetComposer = () => {
    setFile(null);
    setLabel("");
    setProgress(null);
    if (fileInput.current) fileInput.current.value = "";
  };

  const pick = (picked: File | undefined) => {
    if (!picked) return;
    if (!/\.zip$/i.test(picked.name)) {
      if (fileInput.current) fileInput.current.value = "";
      push({ title: t("Use a .zip archive"), description: t("Save snapshots are stored as zip files."), tone: "danger" });
      return;
    }
    if (picked.size > MAX_SAVE_BYTES) {
      if (fileInput.current) fileInput.current.value = "";
      push({ title: t("Archive too large"), description: t("Saves are limited to 2 GiB."), tone: "danger" });
      return;
    }
    setFile(picked);
    requestAnimationFrame(() => labelInput.current?.focus());
  };

  const upload = async () => {
    if (!file || uploading) return;
    setUploading(true);
    setProgress(null);
    try {
      const snapshot = await api.uploadSave(gameId, file, label.trim() || undefined, (loaded, total) =>
        setProgress({ loaded, total }),
      );
      await invalidate();
      push({
        title: t("Save uploaded"),
        description: `${snapshot.label} · ${formatBytes(snapshot.size)}`,
        tone: "success",
      });
      resetComposer();
      setComposerOpen(false);
    } catch (cause) {
      push({ title: t("Upload did not finish"), description: errorMessage(cause), tone: "danger" });
    } finally {
      setUploading(false);
      setProgress(null);
    }
  };

  const download = async (snapshot: SaveSnapshot) => {
    setDownloadingId(snapshot.id);
    try {
      await api.downloadSave(snapshot.id);
      if (USING_MOCKS) {
        push({ title: t("Demo build"), description: t("The archive is a placeholder; a real server streams the .zip.") });
      } else {
        push({ title: t("Save downloaded"), description: snapshot.fileName });
      }
    } catch (cause) {
      push({ title: t("Download did not start"), description: errorMessage(cause), tone: "danger" });
    } finally {
      setDownloadingId(null);
    }
  };

  const remove = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await api.deleteSave(deleteTarget.id);
      await invalidate();
      push({ title: t("Save deleted"), description: t("{label} is no longer on your account.", { label: deleteTarget.label }), tone: "success" });
      setDeleteTarget(null);
    } catch (cause) {
      push({ title: t("Could not delete the save"), description: errorMessage(cause), tone: "danger" });
    } finally {
      setDeleting(false);
    }
  };

  const toggleSync = async (enabled: boolean) => {
    if (toggling) return;
    setToggling(true);
    try {
      await cloudSaves.setSync(gameId, enabled);
      await invalidateStatus();
      await queryClient.invalidateQueries({ queryKey: qk.desktopSettings });
      push({
        title: enabled ? "Automatic backup on" : "Automatic backup off",
        description: enabled ? "Save files are archived after each session." : "No automatic uploads for this game.",
        tone: "success",
      });
    } catch (cause) {
      push({ title: "Could not change automatic backup", description: errorMessage(cause), tone: "danger" });
    } finally {
      setToggling(false);
    }
  };

  const describeSync = (next: CloudSaveStatus) => {
    if (next.pending.error) {
      push({
        title: "Cloud save sync failed",
        description: next.pending.nextAttemptAt
          ? `${next.pending.error} Retrying automatically.`
          : next.pending.error,
        tone: "danger",
      });
      return;
    }
    if (!next.latest) {
      push({ title: "Cloud save sync", description: next.message ?? "Nothing to upload yet." });
      return;
    }
    push({
      title: "Cloud save synced",
      description: `Latest snapshot ${formatBytes(next.latest.size)} · ${formatDate(next.latest.createdAt)}`,
      tone: "success",
    });
  };

  const syncNow = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const next = await cloudSaves.syncNow(gameId);
      queryClient.setQueryData(qk.cloudSaveStatus.forGame(gameId), next);
      await invalidate();
      describeSync(next);
    } catch (cause) {
      push({ title: "Could not sync the save", description: errorMessage(cause), tone: "danger" });
    } finally {
      setSyncing(false);
    }
  };

  const restoreRemote = async () => {
    setRestoring(true);
    try {
      const outcome = await cloudSaves.restore(gameId, "remote");
      await Promise.all([invalidate(), invalidateStatus()]);
      push({
        title: outcome.restored ? "Server snapshot restored" : "Nothing restored",
        description: outcome.backupPath
          ? `${outcome.message} Local backup: ${outcome.backupPath}`
          : outcome.message,
        tone: outcome.restored ? "success" : "default",
      });
      setRestoreOpen(false);
      setConflictOpen(false);
    } catch (cause) {
      push({ title: "Could not restore the snapshot", description: errorMessage(cause), tone: "danger" });
    } finally {
      setRestoring(false);
    }
  };

  const changePolicy = async (policy: SaveConflictPolicy) => {
    if (policyBusy) return;
    setPolicyBusy(true);
    try {
      await cloudSaves.setPolicy(
        gameId,
        policy,
        policy === "prefer_device" ? status?.deviceId ?? null : null,
      );
      await invalidateStatus();
      push({
        title:
          policy === "prefer_device"
            ? t("This device now wins conflicts")
            : t("Ludex will ask on conflicts"),
        tone: "default",
      });
    } catch (cause) {
      push({
        title: t("Could not change the save policy"),
        description: errorMessage(cause),
        tone: "danger",
      });
    } finally {
      setPolicyBusy(false);
    }
  };

  const resolveConflict = async (strategy: "remote" | "keep_local") => {
    if (strategy === "remote") {
      setConflictOpen(false);
      setRestoreOpen(true);
      return;
    }
    setConflictBusy("keep_local");
    try {
      const outcome = await cloudSaves.resolveConflict(gameId, "keep_local");
      await Promise.all([invalidate(), invalidateStatus()]);
      push({ title: "Local saves kept", description: outcome.message, tone: "success" });
      setConflictOpen(false);
    } catch (cause) {
      push({ title: "Could not keep the local saves", description: errorMessage(cause), tone: "danger" });
    } finally {
      setConflictBusy(null);
    }
  };

  return (
    <div className="min-w-0">
      <SectionHeader
        title={t("Cloud saves")}
        count={rows.length > 0 ? rows.length : undefined}
        description={t("Restore points stored against your account")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* #393: the account-wide manager, scoped to this game's shelf. */}
            <Link
              to={`/saves?gameId=${gameId}`}
              className="inline-flex h-[30px] items-center gap-1.5 rounded-[var(--r-sm)] border border-line-2 bg-surface px-2.5 text-label text-ink transition-colors hover:border-ink-3 hover:bg-surface-2"
            >
              <Archive className="size-3.5" aria-hidden="true" />
              {t("Manage saves")}
            </Link>
            <Button
              variant={composerOpen ? "ghost" : "default"}
              size="sm"
              icon={composerOpen ? <X className="size-3.5" /> : <Upload className="size-3.5" />}
              aria-expanded={composerOpen}
              aria-controls="cloud-saves-composer"
              onClick={() => {
                if (composerOpen) resetComposer();
                setComposerOpen((open) => !open);
              }}
            >
              {composerOpen ? t("Close") : t("Upload .zip")}
            </Button>
          </div>
        }
      />

      <div className="border-t border-line">
        {/* Local save manager (#295) */}
        <MySavesPanel
          gameId={gameId}
          status={status}
          onChanged={() => {
            void invalidate();
            void invalidateStatus();
          }}
        />

        {/* Automatic sync (#108) */}
        <div className="border-b border-line px-4 py-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3">
              <span
                className="mt-0.5 grid size-8 shrink-0 place-items-center border border-line bg-surface/60"
                aria-hidden="true"
              >
                {status?.toggle.enabled ? (
                  <Cloud className="size-4 text-signal-text" />
                ) : (
                  <CloudOff className="size-4 text-ink-3" />
                )}
              </span>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-x-2 text-body font-medium text-ink">
                  Automatic backup
                  {native && status && (
                    <span
                      className={cn(
                        "text-micro uppercase tracking-[0.08em]",
                        status.toggle.enabled ? "text-signal-text" : "text-ink-3",
                      )}
                    >
                      {status.toggle.enabled ? "on" : status.toggle.reason === "game_off" ? "off · this game" : "off · global"}
                    </span>
                  )}
                </p>
                <p className="mt-0.5 max-w-[62ch] text-meta leading-relaxed text-ink-3">
                  {native
                    ? status
                      ? cloudSaveReasonText(status.toggle)
                      : "Archive the detected save folders after each session."
                    : CLOUD_SAVES_DESKTOP_ONLY}
                </p>
              </div>
            </div>
            {native && status && (
              <Switch
                checked={status.toggle.enabled}
                disabled={toggling}
                onCheckedChange={(enabled) => void toggleSync(enabled)}
                label="Automatic cloud save backup"
              />
            )}
          </div>

          {native && (cloud.isPending || searching) && (
            <div className="mt-4 flex flex-col gap-2">
              <p className="text-meta text-ink-3">
                {searching ? t("Searching for save folders…") : t("Reading the save folder status…")}
              </p>
              <Skeleton className="h-8 w-3/4" />
              <Skeleton className="h-8 w-1/2" />
            </div>
          )}

          {native && cloud.isError && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2" role="alert">
              <p className="text-label text-ink-2">Cloud save status did not load. {errorMessage(cloud.error)}</p>
              <Button variant="ghost" size="sm" disabled={retryBlocked} onClick={retryStatus}>
                {t("Try again")}
              </Button>
            </div>
          )}

          {native && status && (
            <>
              {status.authRequired && (
                <div
                  className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border border-warning/40 bg-warning/[0.05] px-3 py-2.5"
                  role="alert"
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-label font-medium text-ink">
                      <AlertTriangle className="size-3.5 shrink-0 text-warning" aria-hidden="true" />
                      {t("The server rejected the saved session")}
                    </p>
                    <p className="mt-0.5 max-w-[62ch] text-meta leading-relaxed text-ink-2">
                      {t("Automatic backup stopped instead of retrying. Sign in again to keep archiving this game's saves.")}
                    </p>
                  </div>
                  <Button
                    variant="default"
                    size="sm"
                    loading={signingOut}
                    onClick={() => void reauthenticate()}
                  >
                    {t("Sign in again")}
                  </Button>
                </div>
              )}

              {!status.serverConfigured && !status.authRequired && (
                <p className="mt-3 border-l-2 border-line-2 pl-3 text-label leading-relaxed text-ink-3">
                  Connect the desktop app to your Ludex server to upload and restore snapshots.
                </p>
              )}

              {autoFolders.length > 0 && (
                <ul className="mt-4 border-y border-line/70" aria-label={t("Save folders")}>
                  {autoFolders.map((folder) => {
                    const label =
                      folder.status === "saving"
                        ? t("Saving from this folder")
                        : folder.status === "skipped"
                          ? t("Skipped")
                          : t("Waiting for the first session");
                    return (
                      <li
                        key={folder.path}
                        className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
                      >
                        <span
                          className={cn(
                            "size-1.5 shrink-0 rounded-full",
                            folder.status === "saving"
                              ? "bg-signal-text"
                              : folder.status === "skipped"
                                ? "bg-ink-3"
                                : "bg-warning",
                          )}
                          aria-hidden="true"
                        />
                        <span className="text-label text-ink">{label}</span>
                        {folder.status === "skipped" && folder.reason && (
                          <span className="text-meta text-ink-3">{folder.reason}</span>
                        )}
                        <span
                          className="min-w-0 flex-1 truncate text-right font-mono text-micro text-ink-3"
                          title={folder.path}
                        >
                          {folder.path}
                        </span>
                        {folder.sizeBytes > 0 && (
                          <span className="font-mono text-micro text-ink-3">
                            {formatBytes(folder.sizeBytes)}
                          </span>
                        )}
                        {folder.editable && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openChoose(folder.path)}
                          >
                            {t("Choose another folder")}
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              <dl className="mt-4 grid gap-x-8 gap-y-2 font-mono text-micro text-ink-3 sm:grid-cols-2">
                <div className="flex min-w-0 items-baseline justify-between gap-3 border-b border-line/60 pb-1.5">
                  <dt>{t("Last backup")}</dt>
                  <dd className="truncate text-ink-2" title={status.latest?.createdAt}>
                    {status.latest
                      ? `${formatDate(status.latest.createdAt)} · ${formatBytes(status.latest.size)}`
                      : t("Never")}
                  </dd>
                </div>
                <div className="flex min-w-0 items-baseline justify-between gap-3 border-b border-line/60 pb-1.5">
                  <dt>{t("Device")}</dt>
                  <dd className="truncate text-ink-2" title={status.latest?.deviceId ?? undefined}>
                    {status.latest
                      ? status.latest.source === "auto"
                        ? shortDeviceId(status.latest.deviceId)
                        : t("manual upload")
                      : "—"}
                  </dd>
                </div>
                <div className="flex min-w-0 items-baseline justify-between gap-3 border-b border-line/60 pb-1.5">
                  <dt>{t("Local saves")}</dt>
                  <dd className="text-ink-2">
                    {status.localFiles === 0
                      ? t("No files yet")
                      : `${tn(status.localFiles, "1 file", "{count} files")} · ${formatBytes(status.localBytes)}`}
                  </dd>
                </div>
                <div className="flex min-w-0 items-baseline justify-between gap-3 border-b border-line/60 pb-1.5">
                  <dt>{t("Last restore")}</dt>
                  <dd className="truncate text-ink-2" title={status.lastRestoreAt ?? undefined}>
                    {status.lastRestoreAt ? formatDate(status.lastRestoreAt) : t("Never")}
                  </dd>
                </div>
              </dl>

              {status.pending.pending && status.pending.error && (
                <div className="mt-3 flex items-start gap-2 border-l-2 border-warning/60 pl-3" role="status">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
                  <p className="text-label leading-relaxed text-ink-2">
                    {status.pending.error}
                    {status.pending.nextAttemptAt && (
                      <span className="text-ink-3"> {t("Retrying after {when}.", { when: formatDate(status.pending.nextAttemptAt) })}</span>
                    )}
                  </p>
                </div>
              )}

              {status.message && !status.pending.error && (
                <p className="mt-3 whitespace-pre-line text-label leading-relaxed text-ink-3">{status.message}</p>
              )}

              {conflict && (
                <div className="mt-4 border border-warning/40 bg-warning/[0.05] px-3 py-3">
                  <p className="flex items-center gap-2 text-label font-medium text-ink">
                    <AlertTriangle className="size-3.5 text-warning" aria-hidden="true" />
                    {t("Local and server saves both changed")}
                  </p>
                  <p className="mt-1 max-w-[70ch] text-meta leading-relaxed text-ink-2">
                    {t("The local files are newer than the last upload from this machine, and the newest server snapshot is different. Keeping local uploads it as a new snapshot; restoring the server copy writes a local backup first.")}
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <Button
                      variant="default"
                      size="sm"
                      loading={conflictBusy === "keep_local"}
                      onClick={() => void resolveConflict("keep_local")}
                    >
                      {t("Keep local")}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={conflictBusy === "remote"}
                      onClick={() => void resolveConflict("remote")}
                    >
                      {t("Restore server copy")}
                    </Button>
                  </div>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-3">
                <div className="min-w-0">
                  <p className="text-label text-ink">{t("When both devices changed")}</p>
                  <p className="mt-0.5 max-w-[58ch] text-meta leading-relaxed text-ink-3">
                    {t("Ludex never overwrites: the losing save is kept as a restore point.")}
                  </p>
                </div>
                <div className="w-full min-w-[15rem] sm:w-auto">
                  <Select
                    value={status.policy.policy}
                    label={t("Save conflict policy")}
                    disabled={policyBusy}
                    onChange={(policy) => void changePolicy(policy)}
                    options={[
                      { value: "ask", label: t("Ask every time") },
                      { value: "prefer_device", label: t("Always prefer this device") },
                    ]}
                  />
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  variant="default"
                  size="sm"
                  icon={<RefreshCw className="size-3.5" />}
                  loading={syncing}
                  disabled={!status.serverConfigured || status.authRequired}
                  onClick={() => void syncNow()}
                >
                  {t("Sync now")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<RotateCcw className="size-3.5" />}
                  disabled={!status.latest || !status.serverConfigured || status.authRequired}
                  onClick={() => setRestoreOpen(true)}
                >
                  {t("Restore latest")}
                </Button>
              </div>
            </>
          )}
        </div>

        {composerOpen && (
          <div id="cloud-saves-composer" className="flex flex-col gap-3 border-b border-line bg-surface/30 px-4 py-4">
            <label
              onDragOver={(event) => {
                event.preventDefault();
                if (!uploading) setDragging(true);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                if (!uploading) pick(event.dataTransfer.files?.[0]);
              }}
              className={cn(
                "group relative flex cursor-pointer items-center justify-between gap-4 border border-dashed px-3 py-2.5 transition-colors duration-[120ms]",
                "focus-within:border-signal-text/70",
                dragging ? "border-signal/70 bg-signal/[0.06]" : "border-line-2 bg-bg/40 hover:border-ink-3",
                uploading && "pointer-events-none opacity-60",
              )}
            >
              <input
                ref={fileInput}
                type="file"
                accept=".zip,application/zip"
                aria-label={t("Save archive for {title}", { title })}
                className="absolute inset-0 cursor-pointer opacity-0"
                disabled={uploading}
                onChange={(event) => pick(event.target.files?.[0])}
              />
              <span className="flex min-w-0 items-center gap-3">
                <FileArchive className="size-4 shrink-0 text-ink-3 transition-colors group-hover:text-ink-2" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block truncate text-body text-ink">
                    {file ? file.name : t("Choose a .zip archive")}
                  </span>
                  <span className="mt-0.5 block font-mono text-micro text-ink-3">
                    {file ? `${formatBytes(file.size)} · ready to upload` : t("Drag it here or browse · up to 2 GiB")}
                  </span>
                </span>
              </span>
              <span className="shrink-0 text-label text-ink-2 underline-offset-4 group-hover:text-ink group-hover:underline">
                {file ? t("Change") : t("Browse")}
              </span>
            </label>

            <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
              <label className="flex flex-col gap-1.5">
                <span className="sr-only">{t("Snapshot label")}</span>
                <Input
                  ref={labelInput}
                  value={label}
                  maxLength={80}
                  disabled={uploading}
                  onChange={(event) => setLabel(event.target.value)}
                  placeholder={t("Label (optional) — e.g. Before the final boss")}
                  className="h-10 text-body"
                />
              </label>
              <Button
                variant={file ? "primary" : "default"}
                loading={uploading}
                disabled={!file}
                onClick={() => void upload()}
              >
                {t("Upload save")}
              </Button>
            </div>

            {uploading && (
              <div aria-busy="true">
                <Progress value={pct} label={t("Save upload progress")} />
                <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2.5 font-mono text-micro text-ink-3">
                  <span className="text-ink-2">{t("Uploading")}</span>
                  {pct !== null && <span>{formatPercent(pct)}</span>}
                  {progress && (
                    <span>
                      {formatBytes(progress.loaded)} / {formatBytes(progress.total)}
                    </span>
                  )}
                </p>
              </div>
            )}
          </div>
        )}

        {saves.isPending ? (
          <div className="flex flex-col gap-3 py-4">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-4/5" />
          </div>
        ) : saves.isError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-5" role="alert">
            <p className="text-body text-ink-2">{t("Cloud saves didn’t load.")} {errorMessage(saves.error)}</p>
            <Button variant="default" size="sm" onClick={() => void saves.refetch()}>
              {t("Try again")}
            </Button>
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col gap-3 border-b border-line py-5">
            <EmptyState
              compact
              title={t("No snapshots for this game yet")}
              description={t("Saves belong to your account: only you can list, download or delete them. Upload a {zip} of your save folder to keep a restore point.", { zip: ".zip" })}
            >
              {!composerOpen && (
                <Button
                  variant="default"
                  size="sm"
                  icon={<Upload className="size-3.5" />}
                  onClick={() => {
                    setComposerOpen(true);
                    requestAnimationFrame(() => fileInput.current?.focus());
                  }}
                >
                  {t("Upload a save")}
                </Button>
              )}
            </EmptyState>
            <p className="measure font-mono text-micro leading-relaxed text-ink-3">
              {native
                ? t("Launch the game once, then Sync now to create the first automatic snapshot.")
                : t("Automatic snapshots are created by the desktop app after each session.")}
            </p>
          </div>
        ) : (
          <div>
            {rows.map((snapshot) => (
              <div
                key={snapshot.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line py-3"
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-2 truncate text-body text-ink">
                    <span className="truncate">{snapshot.label}</span>
                    {snapshot.source === "auto" && (
                      <span className="shrink-0 border border-line-2 px-1 py-0.5 text-micro uppercase tracking-[0.06em] text-ink-3">
                        auto
                      </span>
                    )}
                    {/* #393: the pointer decides what the next sync compares
                        against, which is not always the newest upload. */}
                    {snapshot.isPrimary && (
                      <span className="shrink-0 text-micro uppercase tracking-[0.08em] text-signal-text">
                        {t("latest")}
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-baseline gap-x-3 font-mono text-micro text-ink-3">
                    <span className="truncate">{snapshot.fileName}</span>
                    <span className="num">{formatBytes(snapshot.size)}</span>
                    <span title={new Date(snapshot.createdAt).toLocaleString("en-GB")}>
                      {formatDate(snapshot.createdAt)}
                    </span>
                    {snapshot.deviceId && <span className="hidden sm:inline">dev {shortDeviceId(snapshot.deviceId)}</span>}
                    <span className="hidden sm:inline" title={snapshot.sha256}>
                      {t("sha {hash}", { hash: snapshot.sha256.slice(0, 10) })}
                    </span>
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<Download className="size-3.5" />}
                    loading={downloadingId === snapshot.id}
                    onClick={() => void download(snapshot)}
                    className="text-ink-2"
                  >
                    {t("Download")}
                  </Button>
                  <IconButton
                    label={t("Delete {label}", { label: snapshot.label })}
                    variant="ghost"
                    className="size-8 text-ink-3 hover:text-danger"
                    onClick={() => setDeleteTarget(snapshot)}
                  >
                    <Trash2 className="size-3.5" />
                  </IconButton>
                </div>
              </div>
            ))}
            <p className="pt-3 text-meta leading-relaxed text-ink-3">
              {t("Snapshots are private to your account and stored as-is; the server never opens them.")}
            </p>
          </div>
        )}
      </div>

      <Dialog
        open={Boolean(chooseTarget)}
        onOpenChange={(open) => !open && setChooseTarget(null)}
        title={t("Choose another save folder")}
        description={t("Ludex archives the folder you pick after each session. The original guess is ignored for this game.")}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setChooseTarget(null)}>
              {t("Cancel")}
            </Button>
            <Button variant="primary" loading={choosing} onClick={() => void chooseAnother()}>
              {t("Use this folder")}
            </Button>
          </>
        }
      >
        <label className="flex flex-col gap-1.5">
          <span className="text-label text-ink-2">{t("Save folder")}</span>
          <Input
            value={choosePath}
            onChange={(event) => setChoosePath(event.target.value)}
            className="h-10 font-mono text-label"
            aria-label={t("Save folder")}
            placeholder={chooseTarget ?? ""}
          />
        </label>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={t("Delete this save?")}
        description={
          deleteTarget
            ? t("{label} · {size}. The archive is removed from the server for good.", {
                label: deleteTarget.label,
                size: formatBytes(deleteTarget.size),
              })
            : ""
        }
        confirmLabel={t("Delete save")}
        loading={deleting}
        onConfirm={() => void remove()}
      />

      <ConfirmDialog
        open={restoreOpen}
        onOpenChange={setRestoreOpen}
        title={t("Restore the server snapshot?")}
        description={
          status && status.localFiles > 0
            ? t("The newest server snapshot replaces the local save files. Ludex writes a timestamped backup of the current local saves first and returns its path.")
            : t("The newest server snapshot is written into the detected save folders. They are currently empty.")
        }
        confirmLabel={status && status.localFiles > 0 ? t("Back up and restore") : t("Restore snapshot")}
        tone="primary"
        loading={restoring}
        onConfirm={() => void restoreRemote()}
      />

      <Dialog
        open={conflictOpen && Boolean(conflict)}
        onOpenChange={setConflictOpen}
        title={t("Local and server saves both changed")}
        description={t("Nothing is overwritten until you choose. Hashes are SHA-256; timestamps are local time.")}
        size="md"
        footer={
          <>
            <Button
              variant="ghost"
              loading={conflictBusy === "keep_local"}
              onClick={() => void resolveConflict("keep_local")}
            >
              {t("Keep this device's save")}
            </Button>
            <Button
              variant="primary"
              loading={conflictBusy === "remote"}
              onClick={() => void resolveConflict("remote")}
            >
              {t("Keep the server copy")}
            </Button>
          </>
        }
      >
        {conflict && (
          <div className="flex flex-col gap-3">
            <p className="text-label leading-relaxed text-ink-2">
              {conflict.reason === "clock_skew"
                ? t("One device's clock is too far from the server to order the saves safely.")
                : conflict.reason === "counter_diverged"
                  ? t("The game's own counter disagrees with the file dates.")
                  : t("Both sides were played since the last sync.")}
            </p>
            {Math.abs(conflict.clockOffsetSecs) > 300 && (
              <p className="border-l-2 border-warning/60 pl-3 text-meta leading-relaxed text-ink-2">
                {t("This device's clock is {minutes} minutes away from the server. The server time decides save order.", {
                  minutes: Math.max(1, Math.round(Math.abs(conflict.clockOffsetSecs) / 60)),
                })}
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <section className="border border-line px-3 py-2.5" aria-label={t("This device")}>
                <p className="text-micro uppercase tracking-[0.08em] text-ink-3">
                  {t("This device")}
                </p>
                <p className="mt-1 truncate text-body text-ink">
                  {conflict.localDeviceLabel ?? t("This machine")}
                </p>
                <dl className="mt-2 flex flex-col gap-1 text-meta text-ink-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <dt>{t("Files")}</dt>
                    <dd className="num">{conflict.localFiles}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <dt>{t("Size")}</dt>
                    <dd className="num">{formatBytes(conflict.localBytes)}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <dt>{t("Modified")}</dt>
                    <dd className="font-mono text-micro" title={conflict.localNewestMtime ?? undefined}>
                      {conflict.localNewestMtime ? formatDate(conflict.localNewestMtime) : t("Unknown")}
                    </dd>
                  </div>
                </dl>
              </section>
              <section className="border border-line px-3 py-2.5" aria-label={t("Server copy")}>
                <p className="text-micro uppercase tracking-[0.08em] text-ink-3">
                  {t("Server copy")}
                </p>
                <p className="mt-1 truncate text-body text-ink" title={conflict.remoteLabel}>
                  {conflict.remoteLabel || t("Save snapshot")}
                </p>
                <dl className="mt-2 flex flex-col gap-1 text-meta text-ink-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <dt>{t("Size")}</dt>
                    <dd className="num">{formatBytes(conflict.remoteSize)}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <dt>{t("Created")}</dt>
                    <dd className="font-mono text-micro" title={conflict.remoteCreatedAt}>
                      {formatDate(conflict.remoteCreatedAt)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <dt>{t("Device")}</dt>
                    <dd className="truncate font-mono text-micro">
                      {shortDeviceId(conflict.remoteDeviceId)}
                    </dd>
                  </div>
                </dl>
              </section>
            </div>
            <p className="text-meta leading-relaxed text-ink-3">
              {t("Both archives stay on the server: the side you do not pick is kept as a restore point.")}
            </p>
          </div>
        )}
      </Dialog>
    </div>
  );
}

/**
 * The Saves group mounts only when it is selected (#189), so the panel is the
 * first paint of that group: the lazy observer that kept it out of the game
 * page's initial load (#159) is no longer needed and would also delay the
 * group heading the sub-nav focuses.
 */
export function CloudSaves({
  gameId,
  title,
  installed,
}: {
  gameId: number;
  title: string;
  /** Detection needs an installed game: an uninstalled page has no folder to scan (#158). */
  installed: boolean;
}) {
  return <CloudSavesPanel gameId={gameId} title={title} installed={installed} />;
}
