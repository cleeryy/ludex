/**
 * Launch log reading helpers (#394).
 *
 * `launch.rs` writes `<appDataDir>/logs/launch-<gameId>-<sessionId>.log` and
 * the game page shows its tail. This module owns the two decisions the card
 * makes about that text, so both are unit-tested without React:
 *
 *  - a small table of known signatures, shown as one neutral hint sentence;
 *  - a fatal-looking line scan over the last few lines.
 *
 * Neither interprets the game's failure: a hint names the subsystem a line
 * mentions, nothing more, and no check ever hides or blocks the raw log.
 */

/** Subsystems the hint table can name. The English copy lives in the card. */
export type LaunchLogHint = "video-memory" | "device-lost" | "no-vulkan" | "steam-client";

export interface LaunchLogHintRule {
  kind: LaunchLogHint;
  /** Case-insensitive substrings; the first rule with a hit wins. */
  patterns: readonly string[];
}

/**
 * Known signatures, in precedence order. The order matters when one tail
 * carries several: a Vulkan device created after a failed allocation is a
 * symptom, so the allocation failure (or the driver reset) is reported first.
 */
export const LAUNCH_LOG_HINTS: readonly LaunchLogHintRule[] = [
  {
    kind: "video-memory",
    patterns: [
      "Failed to allocate video memory",
      "out of video memory",
      "vk::OutOfDeviceMemory",
      "vkAllocateMemory failed",
      "D3D12: Out of memory",
    ],
  },
  {
    kind: "device-lost",
    patterns: ["VK_ERROR_DEVICE_LOST", "device lost"],
  },
  {
    kind: "no-vulkan",
    patterns: ["No compatible graphics device", "Failed to initialize Vulkan"],
  },
  {
    kind: "steam-client",
    patterns: ["Steam is not running"],
  },
];

/** Lines the fatal-looking scan reads from the end of the tail. */
export const ERROR_WINDOW_LINES = 40;

/** `Error`, `failed` and `CRITICAL`, in any casing. */
const ERROR_PATTERN = /error|failed|critical/i;

/** The first known signature in `text`, in table order, or null. */
export function launchLogHint(text: string): LaunchLogHint | null {
  if (!text) return null;
  const haystack = text.toLowerCase();
  for (const rule of LAUNCH_LOG_HINTS) {
    if (rule.patterns.some((pattern) => haystack.includes(pattern.toLowerCase()))) {
      return rule.kind;
    }
  }
  return null;
}

/**
 * True when one of the last {@link ERROR_WINDOW_LINES} lines mentions an
 * error. A line that scrolled out of the window never raises the sentence:
 * an old failure above a clean run is not this run's failure.
 */
export function launchLogHasError(text: string): boolean {
  if (!text) return false;
  return text
    .split("\n")
    .slice(-ERROR_WINDOW_LINES)
    .some((line) => ERROR_PATTERN.test(line));
}
