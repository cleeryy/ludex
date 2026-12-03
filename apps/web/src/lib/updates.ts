import type { UpdateNotificationPreference } from "@/lib/preferences";
import type { UpdateInstall, UpdateStatus } from "@/lib/types";

/** Channel followed by the updater. */
export type UpdateChannel = UpdateStatus["channel"];

/**
 * Update center helpers (#163).
 *
 * The decisions live here, outside React, so they can be unit-tested:
 * - whether an available version should raise a prompt or a badge (skip and
 *   "remind me later" both silence it, but the update stays installable);
 * - whether switching to a channel needs an explicit warning;
 * - how release notes are turned into safe text blocks.
 *
 * Release notes are rendered as React nodes built from these blocks, never as
 * HTML, so a release body cannot inject markup or scripts into the app.
 */

/** Release list, used when no version-specific page is known. */
export const RELEASES_URL = "https://github.com/cleeryy/ludex/releases";
/** localStorage key holding the end of a "remind me later" window. */
export const REMIND_LATER_STORAGE_KEY = "ludex.update.remindAfter";
/** localStorage key remembering the version whose launch prompt was closed. */
export const PROMPTED_STORAGE_KEY = "ludex.update.promptedVersion";
/** localStorage key holding the last in-app update notice (#213). */
export const UPDATE_NOTICE_STORAGE_KEY = "ludex.update.notice";
/** "Remind me later" silences the startup prompt for a day. */
export const REMIND_LATER_MS = 24 * 60 * 60 * 1000;
/** Notes are capped before parsing: a release body is never a document. */
const MAX_NOTES_CHARS = 20_000;


/**
 * Release page for a channel and version, mirroring `updater::release_url_for`.
 *
 * Every build has its own tag (`vX.Y.Z`, `vX.Y.Z-beta.N` or `vX.Y.Z-edge.N`),
 * so both channels link to the exact release. Only an unknown version falls
 * back to the channel landing page.
 */
export function releaseUrl(channel: UpdateChannel, version?: string | null): string {
  const tag = (version ?? "").trim().replace(/^v/, "");
  if (tag) return `${RELEASES_URL}/tag/v${tag}`;
  return channel === "early" ? RELEASES_URL : `${RELEASES_URL}/latest`;
}

/** True for `edge` versions such as `0.3.2-edge.179`. */
export function isPrerelease(version: string): boolean {
  return version.includes("-");
}

/** CI run number of an `edge` build, when the version carries one. */
export function edgeBuildNumber(version: string): number | null {
  const marker = "-edge.";
  const index = version.indexOf(marker);
  if (index === -1) return null;
  const build = Number(version.slice(index + marker.length));
  return Number.isInteger(build) && build > 0 ? build : null;
}

/** True when `available` is exactly the version the user skipped. */
export function isVersionSkipped(
  available: string | null | undefined,
  skipped: string | null | undefined,
): boolean {
  const version = available?.trim();
  const skip = skipped?.trim();
  return Boolean(version && skip && version === skip);
}

/** Whether an available update should raise a prompt or a badge at all. */
export function shouldNotify(
  available: string | null | undefined,
  skipped: string | null | undefined,
): boolean {
  return Boolean(available?.trim()) && !isVersionSkipped(available, skipped);
}

/**
 * Whether the startup prompt should open.
 *
 * A version already prompted (its dialog was closed), a skipped version and an
 * active "remind me later" window all keep it closed. The update center still
 * lists the update in every case.
 */
export function shouldPrompt({
  status,
  skippedVersion,
  remindAfter,
  promptedVersion,
  now = Date.now(),
}: {
  status: Pick<UpdateStatus, "available" | "notify"> | null | undefined;
  skippedVersion: string | null | undefined;
  remindAfter: number | null;
  promptedVersion: string | null | undefined;
  now?: number;
}): boolean {
  const available = status?.available;
  if (!available) return false;
  if (status.notify === false) return false;
  if (isVersionSkipped(available.version, skippedVersion)) return false;
  if (promptedVersion && promptedVersion.trim() === available.version) return false;
  if (remindAfter !== null && Number.isFinite(remindAfter) && now < remindAfter) return false;
  return true;
}

/** Whether the persistent "update available" badge should be visible. */
export function shouldShowBadge(status: UpdateStatus | null | undefined): boolean {
  return Boolean(status?.available) && status?.notify === true;
}

/* --------------------------- install kind (#312) -------------------------- */

/** True when a package manager owns the running executable. */
export function isPackageInstall(kind: string | null | undefined): boolean {
  return kind === "dpkg" || kind === "rpm" || kind === "pacman";
}

/**
 * True when Ludex may not replace the file itself: a package owns it, or it
 * lives in `/opt`, `/usr` or `/usr/local` and no package manages it.
 */
export function needsPackageCommand(kind: string | null | undefined): boolean {
  return kind === "system" || isPackageInstall(kind);
}

/** What the update center can offer: a one-click install or a command block. */
export type UpdateAffordance = "button" | "command";

/**
 * Choose the update action for an install kind.
 *
 * Portable and AppImage installs keep the one-click update (Ludex replaces the
 * file itself). A package-managed or system-owned install gets the command
 * block instead: its file is root-owned, so the button would only download an
 * update it cannot install.
 */
export function updateAffordance(
  status: Pick<UpdateStatus, "install"> | null | undefined,
): UpdateAffordance {
  return needsPackageCommand(status?.install?.kind) ? "command" : "button";
}

/** What owns the install and how to update it. */
export interface UpdateCommand {
  /** Who manages the file, e.g. `pacman ludex-bin` or `root:root (mode 0755)`. */
  managedBy: string;
  /** Command that updates the install. */
  command: string;
  /** AUR helper forms, shown after the package manager command. */
  alternates: string[];
}

/**
 * The command block of a package-managed or system-owned install, or `null`
 * when Ludex installs the update itself.
 */
export function updateCommand(
  install: UpdateInstall | null | undefined,
): UpdateCommand | null {
  if (!install) return null;
  if (install.kind === "system") {
    const target = install.target?.trim() ?? "";
    const command =
      install.command?.trim() ||
      (target ? `sudo install -m755 <downloaded ludex> ${target}` : "");
    if (!command) return null;
    return {
      managedBy: install.owner?.trim() || target || "system",
      command,
      alternates: [],
    };
  }
  if (isPackageInstall(install.kind)) {
    const command = install.command?.trim();
    if (!command) return null;
    const packageName = install.package?.trim();
    return {
      managedBy: packageName ? `${install.kind} ${packageName}` : install.kind,
      command,
      alternates: install.alternateCommands ?? [],
    };
  }
  return null;
}

/* -------------------------- update notices (#213) ------------------------- */

/** Where a new build was announced, so a check never repeats the same notice. */
export type UpdateNoticeState = "shown" | "later";

export interface UpdateNoticeRecord {
  /** Version the notice was raised for. */
  version: string;
  /** `shown` means it was announced; `later` waits for `until`. */
  state: UpdateNoticeState;
  /** End of the "Later" window, or null. */
  until: number | null;
}

/**
 * Whether the in-app update notice should be on screen.
 *
 * One notice per version: a shown version stays quiet on every later check and
 * relaunch. "Later" only delays the same version until the reminder window
 * ends; "Skip this version" is handled by `status.notify === false`, so marking
 * a notice read never skips the update. The update center is the source of
 * truth, so nothing is announced while the user is already there.
 */
export function shouldShowUpdateNotice({
  status,
  preference,
  notice,
  remindAfter,
  onUpdateCenter = false,
  now = Date.now(),
}: {
  status: Pick<UpdateStatus, "available" | "notify"> | null | undefined;
  preference: UpdateNotificationPreference;
  notice: UpdateNoticeRecord | null | undefined;
  remindAfter: number | null;
  onUpdateCenter?: boolean;
  now?: number;
}): boolean {
  const available = status?.available;
  if (!available) return false;
  if (status?.notify === false) return false;
  if (preference === "off") return false;
  if (onUpdateCenter) return false;
  if (remindAfter !== null && Number.isFinite(remindAfter) && now < remindAfter) return false;
  if (notice && notice.version === available.version) {
    if (notice.state === "shown") return false;
    if (notice.state === "later" && notice.until !== null && now < notice.until) return false;
  }
  return true;
}

/**
 * Whether the desktop should raise an OS notification.
 *
 * The OS banner only duplicates the in-app notice when Ludex is in the
 * background: a focused window already shows the card. A running game and the
 * console shell (Sunshine/Big Picture) never get a popup — the overlay and the
 * in-shell toast already cover those. `app-and-os` is the only preference that
 * allows an OS notification; `app` and `off` keep it in the app.
 */
export function shouldSendOsNotification({
  preference,
  focused,
  minimized,
  gameRunning = false,
  consoleActive = false,
}: {
  preference: UpdateNotificationPreference;
  focused: boolean;
  minimized: boolean;
  gameRunning?: boolean;
  consoleActive?: boolean;
}): boolean {
  if (preference !== "app-and-os") return false;
  if (gameRunning || consoleActive) return false;
  if (focused && !minimized) return false;
  return true;
}

/** Last in-app notice, if any. A corrupt record is treated as absent. */
export function readUpdateNotice(): UpdateNoticeRecord | null {
  try {
    const raw = localStorage.getItem(UPDATE_NOTICE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    const version = typeof record.version === "string" ? record.version.trim() : "";
    if (!version) return null;
    const until = typeof record.until === "number" && Number.isFinite(record.until) ? record.until : null;
    return {
      version,
      state: record.state === "later" ? "later" : "shown",
      until,
    };
  } catch {
    return null;
  }
}

function writeUpdateNotice(record: UpdateNoticeRecord): void {
  try {
    localStorage.setItem(UPDATE_NOTICE_STORAGE_KEY, JSON.stringify(record));
  } catch {
    /* private mode or full storage: the in-memory state still works */
  }
}

/** Records that the version was announced; later checks stay silent. */
export function markUpdateNoticeShown(version: string): void {
  const trimmed = version.trim();
  if (!trimmed) return;
  writeUpdateNotice({ version: trimmed, state: "shown", until: null });
}

/** "Later": the same version may be announced again after the window. */
export function markUpdateNoticeLater(
  version: string,
  now = Date.now(),
  delay = REMIND_LATER_MS,
): number {
  const until = now + delay;
  const trimmed = version.trim();
  if (trimmed) writeUpdateNotice({ version: trimmed, state: "later", until });
  return until;
}

export function clearUpdateNotice(): void {
  try {
    localStorage.removeItem(UPDATE_NOTICE_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Switching to early access needs an explicit warning; going back to stable
 * does not, and re-selecting the current channel is a no-op.
 */
export function channelNeedsConfirmation(
  current: UpdateChannel,
  next: UpdateChannel,
): boolean {
  return next !== current && next === "early";
}

export type NoteBlockKind = "heading" | "paragraph" | "bullet";

export interface NoteBlock {
  kind: NoteBlockKind;
  text: string;
}

/** HTML tags, including attributes (`<img src=x onerror=…>`). */
const INLINE_TAG = /<[^>]*>/g;

/**
 * Entities the GitHub API emits, decoded in this order.
 *
 * None of them can produce `<` or `>`, so decoding can never rebuild a tag.
 */
const INLINE_ENTITIES: ReadonlyArray<readonly [RegExp, string]> = [
  [/&amp;/g, "&"],
  [/&quot;/g, '"'],
  [/&#39;|&apos;/g, "'"],
  [/&nbsp;/g, " "],
];

/**
 * Reduce inline Markdown to plain text. Links keep their label (the release
 * page is the canonical, clickable copy), emphasis markers and code fences are
 * dropped, and tag-like sequences are removed so no markup survives.
 *
 * The text is rendered as a React text node, never as HTML, so this is display
 * cleanup rather than a sanitizer. It is still written as a fixpoint loop —
 * decode, strip, repeat until nothing changes — because a single pass is easy
 * to defeat with nesting (`<<b>b>`, `&amp;lt;script&amp;gt;`) and the output is
 * user-visible (#266).
 */
export function stripInlineMarkdown(line: string): string {
  let text = line
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s.,;:!?)]|$)/g, "$1$2");
  for (let pass = 0; pass < 4; pass += 1) {
    const before = text;
    for (const [pattern, replacement] of INLINE_ENTITIES) {
      text = text.replace(pattern, replacement);
    }
    text = text.replace(INLINE_TAG, "");
    if (text === before) break;
  }
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Parse a release body into headings, bullets and paragraphs.
 *
 * Blockquotes become paragraphs, horizontal rules and code-fence markers are
 * dropped, and the result is bounded so a giant release body cannot stall the
 * screen. Returns `[]` when the body is empty (the UI then explains that the
 * build has no notes, as happens for automatic `edge` releases).
 */
export function releaseNoteBlocks(notes: string | null | undefined): NoteBlock[] {
  const source = (notes ?? "").replace(/\r\n?/g, "\n").slice(0, MAX_NOTES_CHARS);
  if (!source.trim()) return [];

  const blocks: NoteBlock[] = [];
  let paragraph: string[] = [];
  let inCode = false;

  const flush = () => {
    if (!paragraph.length) return;
    const text = stripInlineMarkdown(paragraph.join(" "));
    paragraph = [];
    if (text) blocks.push({ kind: "paragraph", text });
  };

  for (const rawLine of source.split("\n")) {
    const line = rawLine.trim();
    if (/^```/.test(line)) {
      flush();
      inCode = !inCode;
      continue;
    }
    if (!line) {
      flush();
      continue;
    }
    if (inCode) {
      paragraph.push(line);
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      const text = stripInlineMarkdown(heading[2]);
      if (text) blocks.push({ kind: "heading", text });
      continue;
    }
    const bullet = /^[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      flush();
      const text = stripInlineMarkdown(bullet[1]);
      if (text) blocks.push({ kind: "bullet", text });
      continue;
    }
    if (/^([-*_])\1{2,}$/.test(line)) {
      flush();
      continue;
    }
    paragraph.push(line.replace(/^>\s?/, ""));
  }
  flush();

  return blocks.slice(0, 200);
}

/** End of the active "remind me later" window, or null. */
export function readRemindAfter(now = Date.now()): number | null {
  try {
    const raw = localStorage.getItem(REMIND_LATER_STORAGE_KEY);
    if (!raw) return null;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= now) return null;
    return value;
  } catch {
    return null;
  }
}

/** Start (or extend) a "remind me later" window and return its end. */
export function setRemindLater(now = Date.now(), delay = REMIND_LATER_MS): number {
  const until = now + delay;
  try {
    localStorage.setItem(REMIND_LATER_STORAGE_KEY, String(until));
  } catch {
    /* private mode or full storage: the in-memory state still works */
  }
  return until;
}

export function clearRemindLater(): void {
  try {
    localStorage.removeItem(REMIND_LATER_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Version whose launch prompt the user already closed.
 *
 * Persisted (not per run): a version prompts once. "Remind me later" is the
 * explicit way to see it again; "Skip this version" silences the version
 * entirely.
 */
export function readPromptedVersion(): string | null {
  try {
    return localStorage.getItem(PROMPTED_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function markPrompted(version: string): void {
  try {
    localStorage.setItem(PROMPTED_STORAGE_KEY, version);
  } catch {
    /* ignore */
  }
}
