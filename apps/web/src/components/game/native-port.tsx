import { useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Copy, ExternalLink } from "lucide-react";
import { api } from "@/lib/api";
import type { BadgeTone } from "@/components/ui/controls";
import type { GameDetail, RecompCandidate, RecompVerdict } from "@/lib/types";
import { qk } from "@/lib/query-keys";
import { t, tn } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { useToast } from "@/state/toasts";
import { Badge, Button, ButtonLink } from "@/components/ui/controls";
import {
  recompCheckCommand,
  recompExpectedFingerprint,
  recompFingerprintLabel,
  recompFingerprints,
  recompProjectUrl,
  recompVerdictLabel,
  sortRecompCandidates,
} from "@/lib/recomp";

/**
 * Native port (#393).
 *
 * A ROM the server identified can have a native port that compiles from the
 * user's own dump. The catalog only says whether this stored build is the one
 * the project accepts; Ludex does not download, build or install the port, so
 * the block offers the project's own guide and a check command instead of an
 * install button. An empty answer draws nothing at all: the block is a
 * finding, not a fixture of every ROM page.
 */
export function NativePortPanel({ game }: { game: GameDetail }) {
  const { push } = useToast();
  const query = useQuery({
    queryKey: qk.game.recomp.forGame(game.id),
    queryFn: () => api.gameRecomp(game.id),
    enabled: game.kind === "rom",
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const candidates = useMemo(
    () => sortRecompCandidates(query.data?.candidates ?? []),
    [query.data],
  );

  const copyCommand = async (command: string) => {
    try {
      await navigator.clipboard.writeText(command);
      push({ title: t("Command copied"), tone: "success" });
    } catch {
      push({ title: t("Could not copy the command"), tone: "danger" });
    }
  };

  // Loading and failure stay silent: a fetch is not a finding, and a server
  // error must not add a box to a page that already has its own error state.
  if (query.isPending || query.isError || candidates.length === 0) return null;

  const multiple = candidates.length > 1;

  return (
    <section
      aria-labelledby="native-port-heading"
      className="overflow-hidden rounded-[var(--r-md)] border border-line-2 bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 bg-surface-2/60 px-4 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <h3
            id="native-port-heading"
            className="text-micro font-medium uppercase tracking-[0.14em] text-ink-3"
          >
            {t("Native port")}
          </h3>
          {multiple && (
            <span className="num text-meta text-ink-3">
              {tn(candidates.length, "1 project", "{count} projects")}
            </span>
          )}
        </div>
        {!multiple && <VerdictBadge verdict={candidates[0].verdict} />}
      </div>

      <ul>
        {candidates.map((candidate) => (
          <CandidateRow
            key={candidate.entry.id}
            candidate={candidate}
            showBadge={multiple}
            onCopy={(command) => void copyCommand(command)}
          />
        ))}
      </ul>
    </section>
  );
}

function CandidateRow({
  candidate,
  showBadge,
  onCopy,
}: {
  candidate: RecompCandidate;
  showBadge: boolean;
  onCopy: (command: string) => void;
}) {
  const { entry, verdict } = candidate;
  const { project, toolchain } = entry;
  const fingerprints = recompFingerprints(entry);
  const expected = recompExpectedFingerprint(entry);
  const command = recompCheckCommand(entry);
  const url = recompProjectUrl(project);

  // The warning above already prints the fingerprint a different build fails
  // on; the footer keeps every other fact so the plate never repeats a hash.
  const footerFingerprints =
    verdict === "differentBuild" ? fingerprints.slice(1) : fingerprints;
  const facts: Fact[] = [
    ...footerFingerprints.map((fingerprint) => ({
      label: recompFingerprintLabel(fingerprint.key),
      value: fingerprint.value,
      mono: true,
    })),
    { label: t("License"), value: project.license, mono: false },
    {
      label: t("Source"),
      value: (
        <>
          <span className="block">{project.host}</span>
          <span className="block">{project.repo}</span>
        </>
      ),
      mono: true,
    },
  ];

  return (
    <li className="border-t border-line">
      <div className="min-w-0 px-4 py-4 sm:px-5 sm:py-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h4 className="text-title font-semibold tracking-[-0.015em] text-ink">
            {project.name}
          </h4>
          {showBadge && <VerdictBadge verdict={verdict} />}
        </div>

        {verdict === "supported" && (
          <p className="mt-1 max-w-[64ch] text-label leading-relaxed text-ink-2">
            {t("This dump matches the supported build.")}
          </p>
        )}

        {verdict === "differentBuild" && (
          <div className="mt-3 max-w-[560px] rounded-[var(--r-sm)] border border-warn/40 bg-warn/10 px-3 py-2.5">
            <p className="flex items-start gap-2 text-label font-medium text-ink">
              <AlertTriangle className="mt-px size-4 shrink-0 text-warn" aria-hidden="true" />
              {t("A port exists, but for another dump build.")}
            </p>
            {expected && (
              <div className="mt-1.5 pl-6">
                <p className="text-micro font-medium uppercase tracking-[0.1em] text-ink-3">
                  {t("Expected {label}", { label: recompFingerprintLabel(expected.key) })}
                </p>
                <p className="mt-0.5 break-all font-mono text-meta leading-relaxed text-ink-2">
                  {expected.value}
                </p>
              </div>
            )}
          </div>
        )}

        {toolchain.requirements.length > 0 && (
          <div className="mt-3">
            <p className="text-micro font-medium uppercase tracking-[0.12em] text-ink-3">
              {t("Needs")}
            </p>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {toolchain.requirements.map((requirement) => (
                <li
                  key={requirement}
                  className="border border-line px-2 py-1 text-meta text-ink-2"
                >
                  {requirement}
                </li>
              ))}
            </ul>
          </div>
        )}

        {command && (
          <div className="mt-3 max-w-[560px]">
            <p className="text-micro font-medium uppercase tracking-[0.12em] text-ink-3">
              {t("Support check")}
            </p>
            <code className="mt-1.5 block overflow-x-auto whitespace-pre rounded-[var(--r-sm)] border border-line bg-bg-deep px-3 py-2 font-mono text-meta leading-relaxed text-ink-2">
              {command}
            </code>
            <p className="mt-1.5 text-meta leading-relaxed text-ink-3">
              {t("Replace {game} with the path to the dump on the machine where you run it.")}
            </p>
          </div>
        )}

        {/* The guide is the only primary action: no build, no install.
            A different build keeps the same link, styled as a secondary. */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <ButtonLink
            href={url}
            target="_blank"
            rel="noreferrer"
            title={url}
            variant={verdict === "supported" ? "primary" : "default"}
            icon={<ExternalLink className="size-4" aria-hidden="true" />}
          >
            {t("Open setup guide")}
          </ButtonLink>
          {command && (
            <Button
              variant="default"
              icon={<Copy className="size-4" aria-hidden="true" />}
              onClick={() => onCopy(command)}
            >
              {t("Copy check command")}
            </Button>
          )}
        </div>
      </div>

      {/* Catalogue footer: the facts stated nowhere else in the plate. A
          different build omits the fingerprint its warning already names. */}
      <dl
        className={cn(
          "grid gap-x-6 gap-y-4 border-t border-line bg-surface-2/30 px-4 py-4 sm:grid-cols-2 sm:px-5",
          FOOTER_COLUMNS[facts.length] ?? "lg:grid-cols-4",
        )}
      >
        {facts.map((fact) => (
          <div key={fact.label} className="min-w-0">
            <dt className="text-micro font-medium uppercase tracking-[0.1em] text-ink-3">
              {fact.label}
            </dt>
            <dd
              className={
                fact.mono
                  ? "mt-1 break-all font-mono text-meta leading-relaxed text-ink-2"
                  : "mt-1 text-label text-ink-2"
              }
            >
              {fact.value}
            </dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

const VERDICT_TONE: Record<RecompVerdict, BadgeTone> = {
  supported: "ok",
  differentBuild: "warn",
  unknown: "outline",
};

interface Fact {
  label: string;
  value: ReactNode;
  mono: boolean;
}

/** One column per fact on a wide plate; tablet pairs them, phones stack. */
const FOOTER_COLUMNS: Record<number, string> = {
  2: "lg:grid-cols-2",
  3: "lg:grid-cols-3",
  4: "lg:grid-cols-4",
};

function VerdictBadge({ verdict }: { verdict: RecompVerdict }) {
  return (
    <Badge tone={VERDICT_TONE[verdict]} led={verdict !== "unknown"}>
      {recompVerdictLabel(verdict)}
    </Badge>
  );
}
