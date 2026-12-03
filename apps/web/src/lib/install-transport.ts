import type { DownloadPolicy, GameVersion } from "@/lib/types";

/**
 * What the install dialog can promise before the first byte (#235).
 *
 * `files` is the launcher path: the server's extracted tree, verified file by
 * file, no archive on this device. `stream` writes ZIP entries as they arrive
 * and keeps no archive. `archive` downloads the whole archive, verifies it,
 * then extracts it. `automatic` means the desktop has not probed the server
 * yet: files when available, a stream for a ZIP, the archive otherwise.
 * `unknown` means the payload has no format metadata at all.
 */
export type DownloadTransport = "files" | "stream" | "archive" | "automatic" | "unknown";

/** What the install dialog lets the user pin for one install (#235). */
export type InstallTransportChoice = "automatic" | "stream" | "archive";

/**
 * Why the Stream choice is unavailable. `streamAvailability` puts a reason the
 * user cannot fix (the server, the container) before the settings switch, so
 * the dialog never sends someone to Settings for a switch that will not help.
 */
export type StreamBlockReason =
  | "disabled-in-settings"
  | "server-unsupported"
  | "not-zip"
  | "unknown-format";

export interface StreamAvailability {
  available: boolean;
  reason: StreamBlockReason | null;
  /** Normalized container name when the payload names one. */
  format: string | null;
}

/** Lower-case container name without the leading dot, or null when absent. */
export function normalizeArchiveFormat(format: string | null | undefined): string | null {
  const normalized = format?.trim().toLowerCase().replace(/^\./, "");
  return normalized ? normalized : null;
}

/**
 * Whether the Stream option can be picked for this version, and the one reason
 * to show when it cannot.
 *
 * Only ZIP archives can stream; 7z/RAR (and a portable installer) always take
 * the archive path. `streamSupported` is authoritative when the server sends
 * it, because the per-entry path also needs a manifest. A reason the user
 * cannot fix (the server or the container) wins over the settings switch, so
 * the dialog never sends someone to Settings for a switch that will not help.
 */
export function streamAvailability(
  version: Pick<GameVersion, "archiveFormat" | "streamSupported">,
  streamInstall = true,
): StreamAvailability {
  const format = normalizeArchiveFormat(version.archiveFormat);
  if (version.streamSupported === false) return { available: false, reason: "server-unsupported", format };
  if (version.streamSupported !== true && format && format !== "zip") {
    return { available: false, reason: "not-zip", format };
  }
  if (version.streamSupported !== true && !format) {
    return { available: false, reason: "unknown-format", format };
  }
  if (!streamInstall) return { available: false, reason: "disabled-in-settings", format };
  return { available: true, reason: null, format };
}

/** True when the server can serve this version as a per-entry stream (#226). */
export function canStream(
  version: Pick<GameVersion, "archiveFormat" | "streamSupported">,
  streamInstall = true,
): boolean {
  return streamAvailability(version, streamInstall).available;
}

/** The payload says nothing about its format: the dialog must not guess. */
function hasFormatMetadata(
  version: Pick<GameVersion, "archiveFormat" | "streamSupported">,
): boolean {
  return Boolean(normalizeArchiveFormat(version.archiveFormat)) || version.streamSupported !== undefined;
}

/**
 * Resolve `downloadPolicy` for one version (#235), in the documented order:
 * file manifest → ZIP stream → classic archive.
 *
 * `fileManifest` is the server probe: `true` means a ready extracted cache,
 * `false` a 409 `extracted_cache_unavailable` (or a disabled cache). When it is
 * omitted the dialog has not asked yet and reports `automatic`.
 */
export function resolveDownloadTransport(
  version: Pick<GameVersion, "archiveFormat" | "streamSupported">,
  policy: DownloadPolicy = "automatic",
  streamInstall = true,
  fileManifest?: boolean,
): DownloadTransport {
  if (policy === "classic") return "archive";
  if (policy === "stream") {
    if (canStream(version, streamInstall)) return "stream";
    return hasFormatMetadata(version) ? "archive" : "unknown";
  }
  if (fileManifest === true) return "files";
  if (fileManifest === false) {
    if (canStream(version, streamInstall)) return "stream";
    return hasFormatMetadata(version) ? "archive" : "unknown";
  }
  return "automatic";
}

/**
 * The per-install `stream` flag the desktop takes: `true` forces the stream,
 * `false` forces the archive, `undefined` follows `downloadPolicy`.
 */
export function transportOverride(choice: InstallTransportChoice): boolean | undefined {
  if (choice === "stream") return true;
  if (choice === "archive") return false;
  return undefined;
}

/**
 * What the chosen option will actually do. `automatic` follows the settings; a
 * pinned stream still falls back to the archive when it is unavailable, so the
 * dialog never promises a transport the desktop would refuse.
 */
export function transportForChoice(
  choice: InstallTransportChoice,
  version: Pick<GameVersion, "archiveFormat" | "streamSupported">,
  policy: DownloadPolicy = "automatic",
  streamInstall = true,
): DownloadTransport {
  if (choice === "archive") return "archive";
  if (choice === "stream") return canStream(version, streamInstall) ? "stream" : "archive";
  return resolveDownloadTransport(version, policy, streamInstall);
}
