import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Check, Download, FolderOpen } from "lucide-react";
import { installBridge } from "@/lib/install";
import {
  streamAvailability,
  transportForChoice,
  transportOverride,
  type DownloadTransport,
  type InstallTransportChoice,
  type StreamBlockReason,
} from "@/lib/install-transport";
import { errorMessage } from "@/lib/http";
import { formatBytes, formatEta, formatSpeed, installPhaseLabel, formatPercent } from "@/lib/format";
import { isNative, native } from "@/lib/native";
import type { GameDetail, GameVersion, InstallJob, LocationStatus } from "@/lib/types";
import { useDownloadsActions, useJob, useResumableJob } from "@/state/downloads";
import { installJobAction } from "@/lib/install-action";
import {
  isVerifyingJob,
  isWaitingForSpaceJob,
  peakEstimate,
  peakEstimateLabel,
  spaceWaitLabel,
  verifyingLabel,
} from "@/lib/install-phase";
import { Badge, Button, Led, Progress, type LedTone } from "@/components/ui/controls";
import { Select } from "@/components/ui/select";
import { Dialog } from "@/components/ui/dialog";
import { VirusTotalArchiveWarning } from "@/components/game/virustotal";
import { t, tn } from "@/lib/i18n";
import { qk } from "@/lib/query-keys";
import { cn } from "@/lib/cn";

/** Keep in sync with `locations::FREE_SPACE_RESERVE_BYTES` (#99). */
const FREE_SPACE_RESERVE = 256 * 1024 * 1024;

/** Sentinel id for the detected drive row (#145); never persisted. */
const SUGGESTED_LOCATION_ID = "suggested-root";

/** The one radio group name inside the dialog. */
const TRANSPORT_GROUP = "install-transport";

/**
 * The install dialog starts a background job and then gets out of the way: the
 * job lives in DownloadsProvider, so closing this window does not stop it.
 *
 * The setup is three quiet sections — where it goes, how it arrives, what it
 * costs — and the transport is an explicit choice, never a side effect of
 * Settings (#235). Once a job exists the setup disappears and the progress
 * panel becomes the surface.
 */
export function InstallDialog({
  open,
  onOpenChange,
  game,
  version,
  rollback = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  game: GameDetail;
  version: GameVersion;
  /** Installing an older version than the one on this device (#168). */
  rollback?: boolean;
}) {
  const downloads = useDownloadsActions();
  const activeJob = useJob(game.id);
  const resumableJob = useResumableJob(game.id);
  const job = activeJob ?? resumableJob;
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [installLocationId, setInstallLocationId] = useState<string>("");
  const [downloadLocationId, setDownloadLocationId] = useState<string>("");
  const [choice, setChoice] = useState<InstallTransportChoice>("automatic");
  const blockedId = useId();

  const { data: settings } = useQuery({
    queryKey: qk.desktopSettings,
    queryFn: () => installBridge.settings(),
    enabled: open,
    staleTime: 30_000,
  });

  const { data: locations } = useQuery<LocationStatus[]>({
    queryKey: qk.desktopLocations,
    queryFn: () => native.listLocations(),
    enabled: open && isNative(),
    staleTime: 20_000,
  });

  // #145: a user who never confirmed an install root gets the detected drive
  // in the picker. It is only added to settings when they choose it in
  // Settings → Storage; starting an install here just uses the path.
  const { data: detected } = useQuery({
    queryKey: qk.desktopStorageSuggestions,
    queryFn: () => native.suggestStorageLocations(),
    enabled: open && isNative(),
    staleTime: 60_000,
  });

  const installLocations = useMemo(
    () => (locations ?? []).filter((location) => location.kind === "install"),
    [locations],
  );
  const downloadLocations = useMemo(
    () => (locations ?? []).filter((location) => location.kind === "download" || location.kind === "temp"),
    [locations],
  );

  const suggestedRoot = useMemo(() => {
    if (!detected?.needsChoice || !detected.recommendedPath) return null;
    if (installLocations.some((location) => location.path === detected.recommendedPath)) return null;
    const match = detected.suggestions.find((item) => item.path === detected.recommendedPath);
    if (!match) return null;
    return {
      id: SUGGESTED_LOCATION_ID,
      label: t("{label} (recommended)", { label: match.label }),
      path: match.path,
      kind: "install" as const,
      default: false,
      exists: match.exists,
      writable: match.writable,
      freeBytes: match.freeBytes,
      totalBytes: match.totalBytes,
      note: match.note,
    } satisfies LocationStatus;
  }, [detected, installLocations]);

  const installOptions = useMemo(
    () => (suggestedRoot ? [suggestedRoot, ...installLocations] : installLocations),
    [suggestedRoot, installLocations],
  );

  const defaultInstallId =
    suggestedRoot?.id ?? installLocations.find((location) => location.default)?.id ?? installLocations[0]?.id ?? "";

  useEffect(() => {
    if (!open) {
      setError(null);
      setStarting(false);
      setChoice("automatic");
      return;
    }
    // Preselect the default location every time the dialog opens (and once the
    // probe list finishes loading). The transport choice is only reset on
    // close, so a late probe never overwrites what the user just picked.
    setInstallLocationId(defaultInstallId);
    setDownloadLocationId("");
  }, [open, defaultInstallId]);

  const installStatus = installOptions.find((location) => location.id === installLocationId) ?? null;
  const downloadStatus = downloadLocations.find((location) => location.id === downloadLocationId) ?? null;
  const sameVolume = !downloadStatus || !installStatus || downloadStatus.path === installStatus.path;
  // #226: staging on the install drive also puts the archive on the install
  // volume, so the peak estimate must not promise it goes to the download
  // folder. The dialog states this before the first byte and the desktop
  // ledger reserves the same peak.
  const stagingOnInstall = settings?.downloadStaging === "installVolume";
  const archiveOnInstallVolume = sameVolume || stagingOnInstall;

  // #235: settings decide the defaults, the radio decides this install. A
  // stream the server or the settings refuse falls back to Automatic instead
  // of leaving a checked but disabled option behind.
  const policy = settings?.downloadPolicy ?? "automatic";
  const streamInstall = settings?.streamInstall ?? true;
  const stream = useMemo(() => streamAvailability(version, streamInstall), [version, streamInstall]);
  const selectedChoice: InstallTransportChoice = choice === "stream" && !stream.available ? "automatic" : choice;
  const transport = transportForChoice(selectedChoice, version, policy, streamInstall);

  // #222: the dialog shows the same peak estimate the desktop reserves (the
  // archive, the extracted tree estimated at 1.5×, plus the safety margin).
  const estimate = peakEstimate(version.size, archiveOnInstallVolume);
  const requiredBytes = estimate.peakBytes;
  // A stream or the server's files never write an archive to the download
  // folder, so its free space must not block that choice. Automatic may fall
  // back to the archive, so it keeps the conservative check.
  const needsDownloadVolume = transport !== "stream" && transport !== "files";
  const spaceError = installStatus?.freeBytes != null && installStatus.freeBytes < requiredBytes
    ? t("Not enough free space on {label}: {free} available, about {needed} needed.", {
        label: installStatus.label,
        free: formatBytes(installStatus.freeBytes),
        needed: formatBytes(requiredBytes),
      })
    : downloadStatus?.freeBytes != null && needsDownloadVolume && !archiveOnInstallVolume && downloadStatus.freeBytes < version.size + FREE_SPACE_RESERVE
      ? t("The download location {label} is too small for this archive.", { label: downloadStatus.label })
      : null;
  const notWritable = Boolean(installStatus && !installStatus.writable);
  const blockedReason = spaceError ?? (notWritable ? t("The install location is not writable.") : null);
  const blocked = Boolean(blockedReason);

  const start = async () => {
    setError(null);
    setStarting(true);
    try {
      await downloads.startInstall({
        gameId: game.id,
        versionId: version.id,
        title: game.title,
        version: version.version,
        executable: game.launch.executable,
        // #145: the recommended drive is not a saved location yet; pass the
        // path directly instead of an id.
        installDir: installLocationId === SUGGESTED_LOCATION_ID ? suggestedRoot?.path : undefined,
        locationId: installLocationId && installLocationId !== SUGGESTED_LOCATION_ID ? installLocationId : undefined,
        downloadLocationId: downloadLocationId || undefined,
        expectedBytes: version.size,
        // `undefined` follows the download policy, `true` forces a stream and
        // `false` forces the archive (#235).
        stream: transportOverride(selectedChoice),
      });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setStarting(false);
    }
  };

  const resume = async () => {
    if (!job) return;
    setError(null);
    setStarting(true);
    try {
      await downloads.resume(job, {
        title: game.title,
        version: version.version,
        executable: game.launch.executable,
      });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setStarting(false);
    }
  };

  const retryAsDownload = async () => {
    if (!job) return;
    setError(null);
    setStarting(true);
    try {
      await downloads.retryAsDownload(job, {
        title: game.title,
        version: version.version,
        executable: game.launch.executable,
      });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setStarting(false);
    }
  };

  const verifying = job ? isVerifyingJob(job) : false;
  // A verifying or finalizing job reports an indeterminate bar: the bytes are
  // complete and a 100 % bar would look frozen (#223/#225).
  const pct = job
    ? verifying || job.phase === "finalizing"
      ? null
      : job.bytesTotal
        ? Math.min(100, (job.bytesDone / job.bytesTotal) * 100)
        : null
    : null;
  // #237: one classifier for every job phase the dialog draws.
  const jobAction = installJobAction(job);
  const active = jobAction === "queued" || jobAction === "installing";
  // "Resume" only when a checkpoint really continues the job; a legacy stream
  // without one gets an explicit "Restart stream" (#205/#208).
  const streamFailed = jobAction === "stream-failed";
  const resumable = jobAction === "paused" || jobAction === "resumable";
  const needsRestart = jobAction === "restart";
  const eta =
    job && active && job.bytesTotal && job.phase === "downloading"
      ? formatEta(job.bytesDone, job.bytesTotal, job.speedBps)
      : null;
  const verifyingLine = job ? verifyingLabel(job) : null;
  const waitingLine = job && isWaitingForSpaceJob(job) ? spaceWaitLabel(job) : null;

  // Where the archive is written, in one short line under the picker. A stream
  // or the server's files never touch this folder, and Automatic only uses it
  // when it falls back to the archive.
  const downloadNote =
    transport === "stream" || transport === "files"
      ? t("No archive is written for this install, so this folder is not used.")
      : transport === "archive"
        ? archiveOnInstallVolume
          ? t("The archive is written next to the install, then extracted.")
          : t("The archive is written here first, then extracted into the install folder.")
        : t("Used only if this install downloads an archive.");

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={rollback ? t("Roll back {title}?", { title: game.title }) : t("Install {title}", { title: game.title })}
      description={
        version.version
          ? `${t("Version {version}", { version: version.version })} · ${formatBytes(version.size)}`
          : formatBytes(version.size)
      }
      size="md"
      scrollBody
      footer={
        jobAction === "done" ? (
          <Button variant="primary" onClick={() => onOpenChange(false)}>
            {t("Done")}
          </Button>
        ) : active && job ? (
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t("Continue in background")}
            </Button>
            {(job.phase === "queued" || job.phase === "downloading" || verifying) &&
            (job.stream !== true || job.resumable) ? (
              <Button variant="default" onClick={() => void downloads.pause(job.jobId)}>
                {t("Pause")}
              </Button>
            ) : null}
            <Button variant="danger" onClick={() => void downloads.cancel(job.jobId)}>
              {t("Cancel")}
            </Button>
          </>
        ) : streamFailed ? (
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t("Close")}
            </Button>
            <Button
              variant="ghost"
              onClick={() =>
                job &&
                void downloads.retryStream(job, { title: game.title, version: version.version, executable: game.launch.executable })
              }
            >
              {t("Restart stream")}
            </Button>
            <Button variant="primary" loading={starting} onClick={() => void retryAsDownload()} icon={<Download className="size-4" />}>
              {t("Retry as download")}
            </Button>
          </>
        ) : resumable ? (
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t("Close")}
            </Button>
            <Button variant="primary" loading={starting} onClick={() => void resume()}>
              {t("Resume")}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t("Cancel")}
            </Button>
            <Button
              variant="primary"
              loading={starting}
              disabled={!job && blocked}
              aria-describedby={!job && blockedReason ? blockedId : undefined}
              onClick={() => void (needsRestart ? resume() : start())}
              icon={<Download className="size-4" />}
            >
              {needsRestart ? t("Restart") : rollback ? t("Roll back and install") : t("Install")}
            </Button>
          </>
        )
      }
    >
      {job ? (
        <div className="flex flex-col gap-3">
          <JobPanel
            job={job}
            pct={pct}
            eta={eta}
            verifyingLine={verifyingLine}
            waitingLine={waitingLine}
            active={active}
            streamFailed={streamFailed}
            onOpenFolder={(path) => void downloads.openFolder(path)}
          />
          {error && <ErrorNotice message={error} />}
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {rollback && (
            <p className="border-l-2 border-signal pl-3 text-label leading-relaxed text-ink-2">
              {t(
                "This version is older than the one installed. Ludex installs it alongside the current files and switches the launch path to it; the previous folder is left on disk. Saves live outside the install folder and are not modified. Older builds may not read saves written by a newer one.",
              )}
            </p>
          )}

          <section className="flex flex-col gap-3">
            <h3 className="text-body font-medium text-ink">{t("Where")}</h3>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-1.5">
                <span className="text-label text-ink-2">{t("Install location")}</span>
                {installOptions.length > 0 ? (
                  <>
                    <Select
                      label={t("Install location")}
                      value={installLocationId}
                      onChange={setInstallLocationId}
                      options={installOptions.map((location) => ({
                        value: location.id,
                        label: location.default ? t("{label} (default)", { label: location.label }) : location.label,
                        hint: location.freeBytes != null ? t("{free} free", { free: formatBytes(location.freeBytes) }) : location.note ?? undefined,
                      }))}
                      className="h-10"
                    />
                    {installStatus && (
                      <div className="min-w-0">
                        <p className="truncate font-mono text-meta text-ink-2" title={installStatus.path} dir="ltr">
                          {installStatus.path}
                        </p>
                        <p className="mt-0.5 text-meta text-ink-3">
                          {installStatus.writable ? t("Writable") : t("Not writable")}
                          {installStatus.freeBytes != null && (
                            <> · {t("{free} free", { free: formatBytes(installStatus.freeBytes) })}</>
                          )}
                        </p>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex flex-col gap-1">
                    {settings?.installDir && (
                      <p className="truncate font-mono text-meta text-ink-2" title={settings.installDir} dir="ltr">
                        {settings.installDir}
                      </p>
                    )}
                    <Link
                      to="/settings?section=storage"
                      onClick={() => onOpenChange(false)}
                      className="w-fit text-meta text-ink-2 underline-offset-4 hover:text-ink hover:underline"
                    >
                      {t("Set in Settings")}
                    </Link>
                  </div>
                )}
              </div>

              <div className="flex min-w-0 flex-col gap-1.5">
                <span className="text-label text-ink-2">{t("Download location")}</span>
                <Select
                  label={t("Download location")}
                  value={downloadLocationId}
                  onChange={setDownloadLocationId}
                  options={[
                    {
                      value: "",
                      label: t("Same as install"),
                      hint: settings?.keepArchives ? t("Archive kept after extraction") : t("Archive deleted after extraction"),
                    },
                    ...downloadLocations.map((location) => ({
                      value: location.id,
                      label: location.label,
                      hint: location.freeBytes != null ? t("{free} free", { free: formatBytes(location.freeBytes) }) : location.note ?? undefined,
                    })),
                  ]}
                  className="h-10"
                />
                <p className="text-meta leading-relaxed text-ink-3">{downloadNote}</p>
              </div>
            </div>
          </section>

          <section className="flex flex-col gap-3 border-t border-line pt-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h3 className="text-body font-medium text-ink">{t("How it arrives")}</h3>
              <span className="text-meta text-ink-3">
                {t("Transport")}: <span className="text-ink-2">{transportLabel(transport)}</span>
              </span>
            </div>
            <fieldset className="min-w-0">
              <legend className="sr-only">{t("How it arrives")}</legend>
              <div className="flex flex-col gap-2">
                <TransportOption
                  name={TRANSPORT_GROUP}
                  checked={selectedChoice === "automatic"}
                  title={t("Automatic")}
                  badge={<Badge tone="default">{t("Recommended")}</Badge>}
                  description={t(
                    "Takes the fastest path your settings allow. Keeps no archive when it can stream or use server files.",
                  )}
                  onSelect={() => setChoice("automatic")}
                />
                <TransportOption
                  name={TRANSPORT_GROUP}
                  checked={selectedChoice === "stream"}
                  disabled={!stream.available}
                  title={t("Stream")}
                  description={t(
                    "No archive is written. Resumes file by file after a pause or a dropped connection.",
                  )}
                  reason={streamReasonText(stream.reason, stream.format)}
                  fix={
                    stream.reason === "disabled-in-settings" ? (
                      <Link
                        to="/settings?section=downloads"
                        onClick={() => onOpenChange(false)}
                        className="font-medium text-ink underline underline-offset-4"
                      >
                        {t("Open download settings")}
                      </Link>
                    ) : null
                  }
                  onSelect={() => setChoice("stream")}
                />
                <TransportOption
                  name={TRANSPORT_GROUP}
                  checked={selectedChoice === "archive"}
                  title={t("Download archive")}
                  description={t(
                    "The archive stays on disk until extraction finishes. Resumes from the last byte.",
                  )}
                  onSelect={() => setChoice("archive")}
                />
              </div>
            </fieldset>
          </section>

          <section className="flex flex-col gap-3 border-t border-line pt-5">
            <h3 className="text-body font-medium text-ink">{t("Disk cost")}</h3>
            <div className="overflow-hidden rounded-[var(--r-md)] border border-line bg-surface">
              <div className="flex items-baseline justify-between gap-4 border-b border-line px-4 py-3">
                <div className="min-w-0">
                  <p className="text-meta text-ink-3">{t("Archive")}</p>
                  <p className="truncate font-mono text-meta text-ink-2" title={version.fileName} dir="ltr">
                    {version.fileName}
                  </p>
                </div>
                <p className="num shrink-0 text-body text-ink">{formatBytes(version.size)}</p>
              </div>
              <div className="flex items-baseline justify-between gap-4 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-meta text-ink-3">{t("Peak disk use")}</p>
                  {installStatus && <p className="truncate text-meta text-ink-3">{installStatus.label}</p>}
                </div>
                <p className="num shrink-0 text-title font-semibold leading-none tracking-[-0.02em] text-ink">
                  {formatBytes(estimate.peakBytes)}
                </p>
              </div>
            </div>
            <details className="text-meta text-ink-3">
              <summary className="w-fit cursor-pointer list-none text-ink-2 underline-offset-4 hover:text-ink hover:underline [&::-webkit-details-marker]:hidden">
                {t("How this is calculated")}
              </summary>
              <p className="mt-1.5 leading-relaxed">{peakEstimateLabel(estimate, archiveOnInstallVolume)}</p>
            </details>
          </section>

          {/* #224: advisory only. A malicious archive is loud, never blocking. */}
          <VirusTotalArchiveWarning gameId={game.id} versionId={version.id} />

          {blockedReason && (
            <p
              id={blockedId}
              className="flex items-start gap-2 border-l-2 border-warn pl-3 text-label leading-relaxed text-ink-2"
            >
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
              <span>{blockedReason}</span>
            </p>
          )}

          {error && <ErrorNotice message={error} />}
        </div>
      )}
    </Dialog>
  );
}

/** One transport card: a native radio, a one-line consequence, and its reason. */
function TransportOption({
  name,
  checked,
  disabled = false,
  title,
  description,
  reason,
  fix,
  badge,
  onSelect,
}: {
  name: string;
  checked: boolean;
  disabled?: boolean;
  title: string;
  description: string;
  reason?: string | null;
  fix?: ReactNode;
  badge?: ReactNode;
  onSelect: () => void;
}) {
  const id = useId();
  const descriptionId = `${id}-description`;
  const reasonId = `${id}-reason`;

  return (
    <div
      className={cn(
        "rounded-[var(--r-md)] border p-3 transition-colors duration-[120ms]",
        checked && !disabled ? "border-signal/60 bg-signal/10" : "border-line",
        !checked && !disabled && "hover:border-line-2",
        disabled && "bg-surface/40",
      )}
    >
      <div className="flex items-start gap-3">
        <input
          id={id}
          type="radio"
          name={name}
          checked={checked}
          disabled={disabled}
          onChange={onSelect}
          aria-describedby={disabled && reason ? `${descriptionId} ${reasonId}` : descriptionId}
          className="mt-1 size-3.5 shrink-0 accent-[var(--signal)]"
        />
        <label
          htmlFor={id}
          className={cn("min-w-0 flex-1", disabled ? "cursor-not-allowed" : "cursor-pointer")}
        >
          <span className="flex flex-wrap items-center gap-2">
            <span className={cn("text-body font-medium", disabled ? "text-ink-3" : "text-ink")}>{title}</span>
            {badge}
          </span>
          <span
            id={descriptionId}
            className={cn(
              "mt-0.5 block text-label leading-relaxed",
              disabled ? "text-ink-3" : "text-ink-2",
            )}
          >
            {description}
          </span>
        </label>
      </div>
      {disabled && reason && (
        <div
          id={reasonId}
          className="mt-2 flex items-start gap-1.5 border-t border-line ps-[26px] pt-2 text-meta leading-relaxed text-ink-2"
        >
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
          <span>
            {reason}
            {fix && <> {fix}</>}
          </span>
        </div>
      )}
    </div>
  );
}

/** The job view: phase, one readable metric grid, and the notes that matter. */
function JobPanel({
  job,
  pct,
  eta,
  verifyingLine,
  waitingLine,
  active,
  streamFailed,
  onOpenFolder,
}: {
  job: InstallJob;
  pct: number | null;
  eta: string | null;
  verifyingLine: string | null;
  waitingLine: string | null;
  active: boolean;
  streamFailed: boolean;
  onOpenFolder: (path: string) => void;
}) {
  const transport = job.fileManifest ? t("Files") : job.stream ? t("Stream") : t("Archive");
  // A queued job often carries "Queued" as its message, which would print the
  // phase twice. Keep the message only when it adds information.
  const message = jobMessage(job);

  if (job.phase === "done") {
    return (
      <div className="rounded-[var(--r-md)] border border-line bg-surface p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-ink">
            <Check className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-body font-medium text-ink">{t("Installed")}</p>
            {job.installPath && (
              <p className="truncate font-mono text-meta text-ink-3" dir="ltr" title={job.installPath}>
                {job.installPath}
              </p>
            )}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Badge tone="default">{transport}</Badge>
          {job.installPath && (
            <button
              type="button"
              onClick={() => onOpenFolder(job.installPath!)}
              className="flex w-fit items-center gap-1.5 text-meta text-ink-2 transition-colors hover:text-ink"
            >
              <FolderOpen className="size-3.5" aria-hidden="true" />
              {t("Open install folder")}
            </button>
          )}
        </div>
        {message && <p className="mt-3 text-meta leading-relaxed text-ink-2">{message}</p>}
      </div>
    );
  }

  const metrics: { label: string; value: string; detail: string | null }[] = [
    {
      label: t("Done"),
      value: formatBytes(job.bytesDone),
      detail: job.bytesTotal ? t("of {total}", { total: formatBytes(job.bytesTotal) }) : null,
    },
  ];
  if (job.phase === "downloading" && job.speedBps > 0) {
    metrics.push({ label: t("Speed"), value: formatSpeed(job.speedBps), detail: null });
  }
  if (eta) metrics.push({ label: t("Left"), value: eta, detail: null });
  if (job.entriesTotal) {
    metrics.push({
      label: t("Files"),
      value: `${job.entriesDone ?? 0} / ${job.entriesTotal}`,
      detail: null,
    });
  }

  return (
    <div className="flex flex-col gap-4 rounded-[var(--r-md)] border border-line bg-surface p-4 sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Led tone={jobLedTone(job)} pulse={job.phase === "downloading"} />
          <span className="text-body font-medium text-ink">{installPhaseLabel(job.phase)}</span>
          <Badge tone="default">{transport}</Badge>
        </div>
        {pct !== null && (
          <span className="num shrink-0 text-title font-semibold leading-none tracking-[-0.02em] text-ink">
            {formatPercent(pct)}
          </span>
        )}
      </div>

      <Progress value={pct} label={t("Install progress")} className="h-2" />

      {waitingLine && (
        <p className="flex items-start gap-2 border-l-2 border-warn pl-3 text-label leading-relaxed text-ink-2">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
          <span>{waitingLine}</span>
        </p>
      )}

      {verifyingLine && <p className="text-label text-ink-2">{verifyingLine}</p>}

      {job.reconnecting ? (
        <p className="flex items-center gap-2 text-label text-ink-2" title={job.lastError ?? undefined}>
          <Led tone="warn" pulse />
          {t("Connection lost, resuming from {percent}", { percent: formatPercent(pct ?? 0) })}
        </p>
      ) : message ? (
        <p className="text-label leading-relaxed text-ink-2">{message}</p>
      ) : null}

      <dl
        className={cn(
          "grid gap-px overflow-hidden rounded-[var(--r-md)] border border-line bg-line",
          metrics.length === 1 ? "grid-cols-1" : "grid-cols-2",
        )}
      >
        {metrics.map((metric, index) => (
          <div
            key={metric.label}
            className={cn(
              "bg-surface px-4 py-3",
              metrics.length > 1 && metrics.length % 2 === 1 && index === metrics.length - 1 && "col-span-2",
            )}
          >
            <dt className="text-meta text-ink-3">{metric.label}</dt>
            <dd className="num mt-1 text-lead font-semibold leading-none tracking-[-0.02em] text-ink sm:text-title">
              {metric.value}
            </dd>
            {metric.detail && <dd className="mt-1 text-meta text-ink-3">{metric.detail}</dd>}
          </div>
        ))}
      </dl>

      {job.currentEntry && (
        <div className="min-w-0">
          <p className="text-meta text-ink-3">{t("Current file")}</p>
          <p className="truncate font-mono text-meta text-ink-2" title={job.currentEntry} dir="ltr">
            {job.currentEntry}
          </p>
        </div>
      )}

      {job.resumedEntries !== null && job.resumedEntries > 0 && (
        <p className="text-meta leading-relaxed text-ink-3">
          {tn(
            job.resumedEntries,
            "Resumed {count} file already on disk.",
            "Resumed {count} files already on disk.",
            { count: job.resumedEntries },
          )}
        </p>
      )}

      {active && (
        <p className="text-meta leading-relaxed text-ink-3">
          {t("You can close this window. The install keeps running and stays in Downloads.")}
        </p>
      )}

      {streamFailed && (
        <p className="text-meta leading-relaxed text-ink-3">
          {t(
            "This stream has no per-file checkpoint and cannot be resumed; retrying as a download keeps the archive so it can resume.",
          )}
        </p>
      )}

      {job.stream && job.resumable && !streamFailed && (
        <p className="text-meta leading-relaxed text-ink-3">
          {t(
            "Stream installs resume file by file: closing or losing the connection never re-downloads completed files.",
          )}
        </p>
      )}

      {job.installPath && (
        <button
          type="button"
          onClick={() => onOpenFolder(job.installPath!)}
          className="flex w-fit items-center gap-1.5 text-meta text-ink-2 transition-colors hover:text-ink"
        >
          <FolderOpen className="size-3.5" aria-hidden="true" />
          {t("Open install folder")}
        </button>
      )}
    </div>
  );
}

/** `job.message` unless it only repeats the phase label (case-insensitive). */
function jobMessage(job: InstallJob): string | null {
  const message = job.message?.trim();
  if (!message) return null;
  return message.toLowerCase() === installPhaseLabel(job.phase).trim().toLowerCase() ? null : message;
}

function ErrorNotice({ message }: { message: string }) {
  return (
    <p role="alert" className="flex items-start gap-2 border-l-2 border-danger pl-3 text-label leading-relaxed text-danger">
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}

function transportLabel(transport: DownloadTransport): string {
  switch (transport) {
    case "files":
      return t("Files");
    case "stream":
      return t("Stream");
    case "archive":
      return t("Archive");
    default:
      return t("Automatic");
  }
}

function streamReasonText(reason: StreamBlockReason | null, format: string | null): string | null {
  switch (reason) {
    case "disabled-in-settings":
      return t("Stream installs are turned off in Settings → Downloads.");
    case "server-unsupported":
      return t("The server cannot stream this archive.");
    case "not-zip":
      return t("Only ZIP archives can stream. This one is {format}.", { format: format ?? "" });
    case "unknown-format":
      return t("This version has no format details, so streaming cannot be chosen.");
    default:
      return null;
  }
}

function jobLedTone(job: InstallJob): LedTone {
  switch (job.phase) {
    case "done":
      return "ok";
    case "error":
    case "cancelled":
    case "interrupted":
      return "danger";
    case "waitingForSpace":
      return "warn";
    case "paused":
      return "muted";
    case "verifying":
      return "info";
    default:
      return "signal";
  }
}
