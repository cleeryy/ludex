import { useQuery } from "@tanstack/react-query";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { isNative, native } from "@/lib/native";
import { qk } from "@/lib/query-keys";

/**
 * System → About (M5.2, audit #7). The only place in the console that prints
 * the version, the server, the account and paths; the old footer table that
 * repeated them on every section is gone. Desktop facts (install folders and
 * the runtime graphics probe) only appear where they exist.
 */
export function SettingsAbout({
  version,
  serverLabel,
  accountName,
  installDir,
  libraryDir,
  unavailable,
}: {
  version: string;
  serverLabel: string | null;
  accountName: string | null;
  installDir: string | null;
  libraryDir: string | null;
  /** Shown for a fact that only exists in the desktop app. */
  unavailable: string;
}) {
  const graphics = useQuery({
    queryKey: qk.runtimeGraphics,
    queryFn: () => native.runtimeGraphicsInfo(),
    enabled: isNative(),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const info = graphics.data ?? null;

  const renderer = info
    ? [
        info.webkit ? `${info.webkit.soname.replace(/^lib/, "")} ${info.webkit.version}` : null,
        info.gpu ? `${info.gpu.vendor} ${info.gpu.driver}` : null,
        info.env.sessionType,
        info.env.dmabufRenderer ? `dmabuf ${info.env.dmabufRenderer}` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  const facts: Array<{ label: string; value: string; mono?: boolean }> = [
    { label: t("Version"), value: `v${version}`, mono: true },
    { label: t("Server"), value: serverLabel ?? unavailable },
    { label: t("Account"), value: accountName ?? unavailable },
    { label: t("Install folder"), value: installDir ?? unavailable, mono: true },
    { label: t("Library folder"), value: libraryDir ?? unavailable, mono: true },
  ];
  if (renderer) facts.push({ label: t("Graphics"), value: renderer, mono: true });

  return (
    <div className="px-1">
      <h2 className="text-bp-body font-medium text-ink">{t("About")}</h2>
      <dl className="mt-2 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-1.5">
        {facts.map((fact) => (
          <div key={fact.label} className="contents">
            <dt className="text-bp-meta text-ink-3">{fact.label}</dt>
            <dd
              className={cn(
                "min-w-0 truncate text-bp-meta text-ink-2",
                fact.mono && "num",
              )}
              title={fact.value}
            >
              {fact.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
