import { useState } from "react";
import { t } from "@/lib/i18n";
import { Wordmark } from "@/components/brand";
import { cn } from "@/lib/cn";
import { useInputScope } from "@/components/console/input/input-provider";

/**
 * The empty library (M6-C.3). Exit is no longer the only way out: a player on
 * the pad can rescan (admins), install the desktop app, or change account.
 * One scope, one ring — the same grammar as the sheets.
 */
export function EmptyLibrary({
  isAdmin,
  onRescan,
  onInstallApp,
  onChangeAccount,
}: {
  isAdmin: boolean;
  onRescan: () => void;
  onInstallApp: () => void;
  onChangeAccount: () => void;
}) {
  const actions = [
    ...(isAdmin ? [{ id: "rescan", label: t("Scan library"), run: onRescan }] : []),
    { id: "install-app", label: t("Install the desktop app"), run: onInstallApp },
    { id: "change-account", label: t("Change account"), run: onChangeAccount },
  ];
  const [index, setIndex] = useState(0);
  const clamped = Math.min(index, actions.length - 1);

  useInputScope({
    id: "console-empty-library",
    onAction: (action) => {
      if (action === "confirm") actions[clamped]?.run();
      else if (action === "down" || action === "right")
        setIndex((current) => Math.min(actions.length - 1, current + 1));
      else if (action === "up" || action === "left") setIndex((current) => Math.max(0, current - 1));
    },
    onKey: (event) => {
      if (event.key === "Enter") {
        actions[clamped]?.run();
        return true;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowRight") {
        setIndex((current) => Math.min(actions.length - 1, current + 1));
        return true;
      }
      if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
        setIndex((current) => Math.max(0, current - 1));
        return true;
      }
      return false;
    },
  });

  return (
    <div
      className="flex min-h-0 flex-1 flex-col items-start justify-center gap-4 bp-pad-x"
      data-bp-empty-library="true"
    >
      <Wordmark height={48} cut="console" className="text-ink" />
      <p className="max-w-[56ch] text-bp-body leading-relaxed text-ink-2">
        {t("The library is empty. Add a game first.")}
      </p>
      <ul className="flex w-full max-w-[560px] flex-col gap-2">
        {actions.map((action, position) => (
          <li key={action.id}>
            <button
              type="button"
              data-focused={position === clamped ? "true" : undefined}
              data-bp-empty-action={action.id}
              aria-label={action.label}
              onPointerEnter={() => setIndex(position)}
              onClick={action.run}
              className={cn(
                "bp-row flex min-h-[calc(var(--bp-u)*64)] w-full items-center px-4 text-start text-bp-body font-medium text-ink",
                position === clamped && "bg-surface-2",
              )}
            >
              {action.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
