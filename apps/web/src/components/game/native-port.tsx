import { useId, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Copy, ExternalLink, FolderOpen, Play, RotateCcw } from "lucide-react";
import { api } from "@/lib/api";
import type { BadgeTone } from "@/components/ui/controls";
import type { GameDetail, InstalledGame, RecompCandidate, RecompVerdict } from "@/lib/types";
import { qk } from "@/lib/query-keys";
import { t, tn } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/http";
import { isNative, native } from "@/lib/native";
import { useInstalledMap, useLaunchGame } from "@/lib/hooks";
import { recompBridge, recompSetupAvailable } from "@/lib/recomp-bridge";
import { recompBuilderNames, recompCanSetUp } from "@/lib/recomp-setup";
import { useToast } from "@/state/toasts";
import { Badge, Button, ButtonLink } from "@/components/ui/controls";
import { RecompSetupPanel } from "@/components/game/recomp-setup";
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
 * user's own dump. The server says whether this stored build is one the
 * project accepts. In a browser the block is a finding: the project's guide
 * and a check command, no install button. In the desktop app a catalogued
 * CLI gets the setup flow itself — probe the builder, check the dump, build,
 * register the binary — while `automation: "guide"` entries keep the guide.
 * An empty answer draws nothing at all.
 */
export function NativePortPanel({ game }: { game: GameDetail }) {
  const { push } = useToast();
  const launch = useLaunchGame();
  const installed = useInstalledMap().get(game.id);
  const recompInstalled = installed?.source === "recomp" ? installed : undefined;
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

  const play = (row: InstalledGame) => {
    if (!isNative()) {
      push({
        title: t("Demo build"),
        description: t("Launching a game needs the Ludex desktop app."),
      });
      return;
    }
    launch.mutate({ id: game.id, title: game.title, executable: row.executable });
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
        {!multiple && (recompInstalled ? <InstalledBadge /> : <VerdictBadge verdict={candidates[0].verdict} />)}
      </div>

      <ul>
        {candidates.map((candidate) => (
          <CandidateRow
            key={candidate.entry.id}
            game={game}
            candidate={candidate}
            showBadge={multiple}
            installed={
              recompInstalled && (!multiple || recompInstalled.title === candidate.entry.title)
                ? recompInstalled
                : undefined
            }
            playing={launch.isPending}
            onPlay={play}
            onCopy={(command) => void copyCommand(command)}
          />
        ))}
      </ul>
    </section>
  );
}

function CandidateRow({
  game,
  candidate,
  showBadge,
  installed,
  playing,
  onPlay,
  onCopy,
}: {
  game: GameDetail;
  candidate: RecompCandidate;
  showBadge: boolean;
  installed?: InstalledGame;
  playing: boolean;
  onPlay: (row: InstalledGame) => void;
  onCopy: (command: string) => void;
}) {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const panelId = useId();
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupBusy, setSetupBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);

  const { entry, verdict } = candidate;
  const { project, toolchain } = entry;
  const fingerprints = recompFingerprints(entry);
  const expected = recompExpectedFingerprint(entry);
  const command = recompCheckCommand(entry);
  const url = recompProjectUrl(project);
  const names = recompBuilderNames(entry);

  // Probing only happens where a setup can run: the desktop app, a `cli`
  // entry, a supported dump and no install already owning the game.
  const desktopSetup = recompSetupAvailable() && recompCanSetUp(candidate) && !installed;
  const tool = useQuery({
    queryKey: qk.game.recomp.tool(entry.id),
    queryFn: () => recompBridge.toolStatus(entry.id),
    enabled: desktopSetup,
    retry: false,
    staleTime: 30_000,
  });
  const toolReady = tool.data?.found === true;
  const toolMissing = tool.data?.found === false;

  const locate = async (kind: "file" | "folder") => {
    setLocating(true);
    setLocateError(null);
    try {
      const path = kind === "file" ? await recompBridge.pickBuilder() : await recompBridge.pickBuilderFolder();
      if (!path) return;
      await recompBridge.saveToolPath(entry.id, path);
      const next = await recompBridge.toolStatus(entry.id);
      if (next.found) {
        queryClient.setQueryData(qk.game.recomp.tool(entry.id), next);
      } else {
        setLocateError(
          names.length > 0
            ? t("That path does not run as {names}.", { names: names.join(", ") })
            : t("That path is not the builder."),
        );
      }
    } catch (cause) {
      setLocateError(errorMessage(cause));
    } finally {
      setLocating(false);
    }
  };

  const openFolder = (path: string) => {
    if (!isNative()) {
      push({
        title: t("Demo build"),
        description: t("Opening a folder needs the Ludex desktop app."),
      });
      return;
    }
    void native.openPath(path).catch((cause: unknown) => {
      push({ title: t("Could not open the folder"), description: errorMessage(cause), tone: "danger" });
    });
  };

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

  // The guide is primary only when it is the only action Ludex can offer.
  const guidePrimary = !installed && (!desktopSetup || tool.isError) && verdict === "supported";

  return (
    <li className="border-t border-line">
      <div className="min-w-0 px-4 py-4 sm:px-5 sm:py-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h4 className="text-title font-semibold tracking-[-0.015em] text-ink">
            {project.name}
          </h4>
          {showBadge && (installed ? <InstalledBadge /> : <VerdictBadge verdict={verdict} />)}
        </div>

        {installed ? (
          <p className="mt-1 max-w-[64ch] text-label leading-relaxed text-ink-2">
            {t("Built from your dump on this machine.")}
          </p>
        ) : verdict === "supported" ? (
          <p className="mt-1 max-w-[64ch] text-label leading-relaxed text-ink-2">
            {t("This dump matches the supported build.")}
          </p>
        ) : null}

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

        {command && !setupOpen && !installed && (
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

        {desktopSetup && toolMissing && (
          <p className="mt-3 max-w-[560px] text-label leading-relaxed text-ink-2">
            {names.length > 0
              ? t("The builder was not found: {names}.", { names: names.join(", ") })
              : t("The builder was not found on this machine.")}
          </p>
        )}

        {desktopSetup && tool.isError && (
          <p className="mt-3 max-w-[560px] text-label leading-relaxed text-ink-2">
            {t("This desktop build cannot run the setup flow.")}
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {installed && (
            <Button
              variant="primary"
              loading={playing}
              icon={<Play className="size-4" aria-hidden="true" />}
              onClick={() => onPlay(installed)}
            >
              {t("Play")}
            </Button>
          )}

          {desktopSetup && tool.isPending && (
            <Button variant="default" loading disabled>
              {t("Checking builder")}
            </Button>
          )}

          {desktopSetup && toolReady && (!setupOpen || !setupBusy) && (
            <Button
              variant={setupOpen ? "default" : "primary"}
              aria-expanded={setupOpen}
              aria-controls={panelId}
              onClick={() => setSetupOpen((open) => !open)}
            >
              {setupOpen ? t("Hide setup") : t("Set up")}
            </Button>
          )}

          {desktopSetup && toolMissing && (
            <>
              <Button
                variant="primary"
                loading={locating}
                icon={<FolderOpen className="size-4" aria-hidden="true" />}
                onClick={() => void locate("file")}
              >
                {t("Locate builder")}
              </Button>
              <Button
                variant="quiet"
                disabled={locating}
                onClick={() => void locate("folder")}
              >
                {t("Choose builder folder")}
              </Button>
            </>
          )}

          {desktopSetup && tool.isError && (
            <Button
              variant="default"
              icon={<RotateCcw className="size-4" aria-hidden="true" />}
              onClick={() => void tool.refetch()}
            >
              {t("Check again")}
            </Button>
          )}

          <ButtonLink
            href={url}
            target="_blank"
            rel="noreferrer"
            title={url}
            variant={guidePrimary ? "primary" : "default"}
            icon={<ExternalLink className="size-4" aria-hidden="true" />}
          >
            {t("Open setup guide")}
          </ButtonLink>

          {command && !installed && !setupOpen && (
            <Button
              variant={guidePrimary ? "default" : "quiet"}
              icon={<Copy className="size-4" aria-hidden="true" />}
              onClick={() => onCopy(command)}
            >
              {t("Copy check command")}
            </Button>
          )}

          {installed && (
            <Button
              variant="quiet"
              icon={<FolderOpen className="size-4" aria-hidden="true" />}
              onClick={() => openFolder(installed.installPath)}
            >
              {t("Open build folder")}
            </Button>
          )}
        </div>

        {locateError && (
          <p
            role="alert"
            className="mt-2 max-w-[560px] border-l-2 border-danger pl-3 text-label text-danger"
          >
            {locateError}
          </p>
        )}
      </div>

      {setupOpen && (
        <RecompSetupPanel
          id={panelId}
          game={game}
          entry={entry}
          tool={tool.data ?? null}
          onClose={() => setSetupOpen(false)}
          onBusyChange={setSetupBusy}
        />
      )}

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

function InstalledBadge() {
  return (
    <Badge tone="ok" led>
      {t("Installed")}
    </Badge>
  );
}
