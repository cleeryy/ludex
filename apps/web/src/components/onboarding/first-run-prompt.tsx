import { useState, useSyncExternalStore } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/controls";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { isNative } from "@/lib/native";
import {
  dismissFirstRunPrompt,
  firstRunPromptDismissed,
  hasSkippedOnboarding,
  isWizardActive,
  openOnboarding,
  subscribeWizard,
} from "@/lib/onboarding";
import { useAuth } from "@/state/auth";

/**
 * The desktop app's first-run invitation (#119/#393).
 *
 * The tour used to cover the whole app on the first boot, which made it easy
 * to dismiss without noticing and impossible to find again. The desktop now
 * shows this single line on Home instead: one sentence, one way in, one way to
 * dismiss it for this account on this computer. The browser keeps its
 * once-per-account auto-open because a browser tab is not someone's desktop.
 */
export function FirstRunTourPrompt({ className }: { className?: string }) {
  const { user } = useAuth();
  const wizardActive = useSyncExternalStore(subscribeWizard, isWizardActive);
  const [dismissed, setDismissed] = useState(() => (user ? firstRunPromptDismissed(user.id) : false));

  if (!isNative() || !user || user.onboardingCompletedAt || wizardActive || dismissed) return null;
  // A skipped session means "not now"; resurface on the next visit instead of
  // immediately under the closed tour.
  if (hasSkippedOnboarding(user.id)) return null;

  const hide = () => {
    dismissFirstRunPrompt(user.id);
    setDismissed(true);
  };

  return (
    <div
      className={cn(
        "flex items-center gap-3 border border-line/80 border-s-2 border-s-signal bg-surface/40 px-3 py-2",
        className,
      )}
    >
      <Sparkles className="size-3.5 shrink-0 text-signal-text" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-label text-ink-2">{t("New here? Take the 60-second tour")}</p>
      <Button size="sm" variant="default" onClick={() => openOnboarding()} className="shrink-0">
        {t("Take the tour")}
      </Button>
      <Button size="sm" variant="ghost" onClick={hide} className="shrink-0 px-2 text-ink-3">
        {t("Dismiss")}
      </Button>
    </div>
  );
}
