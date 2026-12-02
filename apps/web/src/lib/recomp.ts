/**
 * Native-port (recomp) presentation helpers.
 *
 * The server decides whether a stored dump is a supported build; this module
 * only turns the catalog facts into the labels, order and command the game page
 * draws. Everything here is pure, so the fingerprint order, the ordering of
 * candidates and the copied command are testable without a query.
 */
import type { RecompCandidate, RecompEntry, RecompProject, RecompVerdict } from "@/lib/types";
import { t } from "@/lib/i18n";

/** Which catalog fingerprint a row stands for. */
export type RecompFingerprintKey = "buildId" | "gameCode" | "sha256" | "titleId";

export interface RecompFingerprint {
  key: RecompFingerprintKey;
  value: string;
}

/**
 * Fingerprints in the order a reader checks them: the build id first because
 * it is the one a `.nup` owner can compare, then the cartridge code, the dump
 * hash and finally the program id.
 */
export function recompFingerprints(entry: RecompEntry): RecompFingerprint[] {
  const rule = entry.match;
  const rows: RecompFingerprint[] = [];
  if (rule.buildIdPrefix) rows.push({ key: "buildId", value: rule.buildIdPrefix });
  if (rule.gameCode) rows.push({ key: "gameCode", value: rule.gameCode });
  if (rule.canonicalSha256) rows.push({ key: "sha256", value: rule.canonicalSha256 });
  if (rule.titleId) rows.push({ key: "titleId", value: rule.titleId });
  return rows;
}

/** The fingerprint a "different build" warning names as the expected one. */
export function recompExpectedFingerprint(entry: RecompEntry): RecompFingerprint | null {
  return recompFingerprints(entry)[0] ?? null;
}

/** Translated label of one fingerprint row. */
export function recompFingerprintLabel(key: RecompFingerprintKey): string {
  switch (key) {
    case "buildId":
      return t("Build ID");
    case "gameCode":
      return t("Game code");
    case "sha256":
      return t("SHA-256");
    case "titleId":
      return t("Title ID");
  }
}

/** Verdict as the plate badge spells it. */
export function recompVerdictLabel(verdict: RecompVerdict): string {
  switch (verdict) {
    case "supported":
      return t("Supported build");
    case "differentBuild":
      return t("Different build");
    default:
      return t("Not checked");
  }
}

/** Project page on its own host; the catalog stores host and `owner/repo` apart. */
export function recompProjectUrl(project: RecompProject): string {
  const host = project.host.trim().replace(/\/+$/, "");
  const repo = project.repo.trim().replace(/^\/+/, "");
  const origin = /^https?:\/\//i.test(host) ? host : `https://${host}`;
  return `${origin}/${repo}`;
}

/**
 * The support-check command with its `{game}` placeholder kept intact. Null
 * when the project publishes no command-line check (launcher-only ports).
 */
export function recompCheckCommand(entry: RecompEntry): string | null {
  const parts = entry.toolchain.check.map((part) => part.trim()).filter(Boolean);
  return parts.length > 0 ? parts.join(" ") : null;
}

const VERDICT_RANK: Record<RecompVerdict, number> = {
  supported: 0,
  differentBuild: 1,
  unknown: 2,
};

/** Supported builds first; ties keep the order the catalog returned. */
export function sortRecompCandidates(candidates: RecompCandidate[]): RecompCandidate[] {
  return candidates
    .map((candidate, index) => ({ candidate, index }))
    .sort(
      (left, right) =>
        VERDICT_RANK[left.candidate.verdict] - VERDICT_RANK[right.candidate.verdict] ||
        left.index - right.index,
    )
    .map(({ candidate }) => candidate);
}
