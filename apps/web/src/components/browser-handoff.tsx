import { ExternalLink, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/controls";
import type { BrowserHandoffState } from "@/lib/browser-handoff";
import { errorMessage } from "@/lib/http";
import { t } from "@/lib/i18n";
import { native } from "@/lib/native";

/**
 * Waiting screen for a browser handoff: progress, the page opened in the
 * browser (including `desktop_state`) and the retry / reopen / cancel actions.
 */
export function BrowserHandoffPanel({
  handoff,
  url,
  title,
  description,
  onCancel,
  idleActionLabel,
  note,
}: {
  handoff: BrowserHandoffState;
  /** Active or candidate server URL, shown before the handoff URL is known. */
  url: string;
  title: string;
  description: string;
  /** Called by the Cancel button after the poll has been stopped. */
  onCancel: () => void;
  /**
   * Label of the primary relaunch button after a cancel. When omitted, an
   * idle panel has no actions (the caller unmounts it on cancel).
   */
  idleActionLabel?: string;
  /** Optional explanatory footnote below the actions. */
  note?: string;
}) {
  const busy = handoff.phase === "starting" || handoff.phase === "waiting";
  const displayUrl = handoff.handoffUrl ?? handoff.webLoginUrl ?? url;

  const openAgain = () => {
    if (!handoff.handoffUrl) return;
    void native.openExternalUrl(handoff.handoffUrl).catch((cause) => handoff.fail(errorMessage(cause)));
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-display font-semibold leading-none tracking-[-0.03em]">{title}</h1>
        <p className="measure text-body leading-relaxed text-ink-3">{description}</p>
      </div>

      {handoff.phase === "error" && (
        <div className="flex flex-col gap-2 border-l-2 border-danger pl-3">
          <p role="alert" className="text-body text-danger">
            {handoff.message}
          </p>
        </div>
      )}

      <div className="flex flex-col gap-3 border border-line bg-surface p-4">
        {busy && (
          <p className="flex items-center gap-2 text-label text-ink-2" role="status">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            {handoff.phase === "starting" ? t("Opening your browser…") : t("Waiting for your browser")}
          </p>
        )}
        <div className="flex flex-col gap-1">
          <span className="text-meta uppercase tracking-[0.12em] text-ink-3">{t("Server address")}</span>
          <span className="break-all font-mono text-meta text-ink-2">{displayUrl}</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {handoff.phase === "error" && (
          <Button
            variant="primary"
            size="lg"
            onClick={() => void handoff.start()}
            icon={<RotateCcw className="size-4" />}
          >
            {t("Try again")}
          </Button>
        )}
        {handoff.phase === "idle" && idleActionLabel && (
          <Button
            variant="primary"
            size="lg"
            onClick={() => void handoff.start()}
            icon={<RotateCcw className="size-4" />}
          >
            {idleActionLabel}
          </Button>
        )}
        {handoff.phase !== "idle" && (
          <Button
            variant={handoff.phase === "error" ? "default" : "primary"}
            size="lg"
            onClick={openAgain}
            disabled={!handoff.handoffUrl}
            icon={<ExternalLink className="size-4" />}
          >
            {t("Open the browser again")}
          </Button>
        )}
        {handoff.phase !== "idle" && (
          <Button variant="quiet" size="lg" onClick={onCancel}>
            {t("Cancel")}
          </Button>
        )}
      </div>

      {note && <p className="border-t border-line pt-4 text-meta leading-relaxed text-ink-3">{note}</p>}
    </div>
  );
}
