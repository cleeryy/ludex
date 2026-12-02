import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CloudOff,
  Download,
  FileArchive,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { api, USING_MOCKS } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/http";
import { formatBytes, formatDate } from "@/lib/format";
import { t, tn } from "@/lib/i18n";
import { isNative } from "@/lib/native";
import { qk } from "@/lib/query-keys";
import {
  SAVE_ARCHIVE_MAX,
  SAVE_DELETE_MAX,
  SAVE_FILTERS,
  promoteRows,
  saveFilterParams,
  savePageStats,
  splitSaveSelection,
  unpromoteRows,
  visibleSaves,
  type SaveFilter,
} from "@/lib/saves";
import type { GlobalSave, GlobalSavePage, SaveDeleteReport } from "@/lib/types";
import { useToast } from "@/state/toasts";
import { EmptyState, ErrorState, PageHeader } from "@/components/page";
import { Badge, Button, Checkbox, IconButton, Input, Skeleton } from "@/components/ui/controls";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";

const PAGE_SIZE = 50;
/** Stop chain-loading short pages after this many, then hand over to the button. */
const MAX_AUTO_PAGES = 10;
const EMPTY_SELECTION: ReadonlySet<number> = new Set();

/** Online status mirrored for the screen: the save manager is network-only. */
function useOnline(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

function filterLabel(filter: SaveFilter): string {
  switch (filter) {
    case "all":
      return t("All");
    case "manual":
      return t("Manual");
    case "auto":
      return t("Auto");
    case "primary":
      return t("Primary");
    case "conflicts":
      return t("Conflicts");
  }
}

function deviceName(save: Pick<GlobalSave, "deviceLabel" | "deviceId" | "source">): string {
  if (save.deviceLabel) return save.deviceLabel;
  if (save.deviceId) return save.deviceId.slice(0, 8);
  return save.source === "manual" ? t("Manual upload") : t("Unknown device");
}

function FilterChip({
  active,
  count,
  label,
  onClick,
}: {
  active: boolean;
  count?: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[var(--r-sm)] border px-2 text-meta transition-colors duration-[120ms]",
        active
          ? "border-signal/60 bg-signal/12 text-signal-text"
          : "border-line-2 text-ink-3 hover:border-ink-3 hover:text-ink-2",
      )}
    >
      {label}
      {count ? (
        <span className={cn("num text-micro", active ? "opacity-80" : "text-warn")}>{count}</span>
      ) : null}
    </button>
  );
}

/** One ledger row: identity and metadata on the left, the three actions right. */
function SaveRow({
  save,
  index,
  selected,
  disabled,
  desktop,
  promoting,
  downloading,
  onSelect,
  onPromote,
  onUnpromote,
  onDownload,
  onDelete,
}: {
  save: GlobalSave;
  index: number;
  selected: boolean;
  disabled: boolean;
  desktop: boolean;
  promoting: boolean;
  downloading: boolean;
  onSelect: (next: boolean) => void;
  onPromote: () => void;
  onUnpromote: () => void;
  onDownload: () => void;
  onDelete: () => void;
}) {
  const conflicted = save.openConflictId !== null;
  const title = `${save.gameTitle} · ${save.label}`;
  return (
    <li
      data-primary={save.isPrimary}
      className={cn(
        "relative flex flex-wrap items-start gap-x-3 gap-y-1.5 border-b border-line px-1 py-3 transition-colors duration-[120ms] sm:py-3.5",
        selected ? "bg-surface/70" : "hover:bg-surface/40",
      )}
    >
      {save.isPrimary && (
        <span className="absolute inset-y-0 start-0 w-[2px] bg-signal" aria-hidden="true" />
      )}
      {!save.isPrimary && conflicted && (
        <span className="absolute inset-y-0 start-0 w-[2px] bg-warn/70" aria-hidden="true" />
      )}

      <div className="pt-0.5">
        <Checkbox
          checked={selected}
          onCheckedChange={onSelect}
          label={t("Select {title}", { title })}
        />
      </div>

      <span
        className="hidden w-6 shrink-0 pt-1 font-mono text-micro tabular-nums text-ink-3 sm:block"
        aria-hidden="true"
      >
        {String(index).padStart(2, "0")}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <Link
            to={`/game/${save.gameId}`}
            className="min-w-0 truncate text-body font-medium text-ink underline-offset-4 hover:underline"
          >
            {save.gameTitle}
          </Link>
          {save.isPrimary && (
            <Badge tone="signal" led>
              {t("Primary")}
            </Badge>
          )}
          {conflicted &&
            (desktop ? (
              <Link
                to={`/game/${save.gameId}?tab=saves`}
                title={t("Resolve the conflict on the game page")}
                className="rounded-[var(--r-xs)] underline-offset-4 hover:underline"
              >
                <Badge tone="warn" led>
                  {t("Conflict")}
                </Badge>
              </Link>
            ) : (
              <Badge tone="warn" led>
                {t("Conflict")}
              </Badge>
            ))}
        </div>
        <p className="mt-0.5 truncate text-label text-ink-2" title={save.label}>
          {save.label}
        </p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 font-mono text-micro text-ink-3">
          <span>{formatDate(save.createdAt)}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{deviceName(save)}</span>
          <span aria-hidden="true">·</span>
          <span className="num">{formatBytes(save.size)}</span>
          <span aria-hidden="true">·</span>
          <span className="uppercase tracking-[0.06em]">{save.source}</span>
          {save.conflictOf != null && (
            <>
              <span aria-hidden="true">·</span>
              <span>{t("kept copy")}</span>
            </>
          )}
        </p>
      </div>

      <div className="flex w-full items-center justify-end gap-1 sm:w-auto">
        {save.isPrimary ? (
          <Button
            variant="ghost"
            size="sm"
            icon={<PinOff className="size-3.5" aria-hidden="true" />}
            loading={promoting}
            disabled={disabled}
            onClick={onUnpromote}
            title={t("The newest save is used again")}
          >
            {t("Unpromote")}
          </Button>
        ) : conflicted ? (
          desktop ? (
            <Link
              to={`/game/${save.gameId}?tab=saves`}
              title={t("Open the game page to resolve the conflict")}
              className="inline-flex h-[30px] items-center gap-1.5 rounded-[var(--r-sm)] border border-warn/45 px-2.5 text-label font-medium text-warn transition-colors duration-[120ms] hover:bg-warn/10"
            >
              <AlertTriangle className="size-3.5" aria-hidden="true" />
              {t("Resolve")}
            </Link>
          ) : null
        ) : (
          <Button
            variant="primary"
            size="sm"
            icon={<Pin className="size-3.5" aria-hidden="true" />}
            loading={promoting}
            disabled={disabled}
            onClick={onPromote}
            title={t("The next sync compares against this save")}
          >
            {t("Promote")}
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="text-ink-2"
          icon={<Download className="size-3.5" aria-hidden="true" />}
          loading={downloading}
          disabled={disabled}
          onClick={onDownload}
        >
          {t("Download")}
        </Button>
        {/* #393: an open conflict refuses deletion on the server; the batch
            dialog names the skipped rows, so the row offers no dead control.
            The empty slot keeps Download on the same column as every row. */}
        {conflicted ? (
          <span className="size-8 shrink-0" aria-hidden="true" />
        ) : (
          <IconButton
            label={t("Delete {title}", { title })}
            variant="ghost"
            className="size-8 text-ink-3 hover:text-danger"
            disabled={disabled}
            title={t("Delete this save")}
            onClick={onDelete}
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
          </IconButton>
        )}
      </div>
    </li>
  );
}

function LedgerSkeleton() {
  return (
    <div className="flex flex-col" aria-busy="true">
      {Array.from({ length: 5 }, (_, index) => (
        <div key={index} className="flex items-start gap-3 border-b border-line px-1 py-3.5">
          <Skeleton className="size-5 shrink-0" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="h-3.5 w-40" />
            <Skeleton className="h-3 w-64 max-w-full" />
            <Skeleton className="h-2.5 w-52 max-w-full" />
          </div>
          <Skeleton className="hidden h-7 w-32 shrink-0 sm:block" />
        </div>
      ))}
    </div>
  );
}

/**
 * Every save on the server (#393): one ledger, one hero action per row.
 *
 * The list is keyset-paginated; counts read "loaded" and never pretend to be a
 * total. Promote is optimistic, so the primary rail, the badge and the pointer
 * move on click, even before the server answers.
 */
export function SavesScreen() {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const online = useOnline();
  const desktop = isNative();
  const [params, setParams] = useSearchParams();

  const scopeId = useMemo(() => {
    const raw = params.get("gameId");
    const value = raw === null ? Number.NaN : Number(raw);
    return Number.isInteger(value) && value > 0 ? value : null;
  }, [params]);

  const scopeGame = useQuery({
    queryKey: qk.game.detail(scopeId ?? undefined),
    queryFn: () => api.getGame(scopeId as number),
    enabled: scopeId !== null,
    staleTime: 60_000,
  });

  const [search, setSearch] = useState("");
  const [queryText, setQueryText] = useState("");
  const [filter, setFilter] = useState<SaveFilter>("all");
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<number>>(EMPTY_SELECTION);
  const [deleteTarget, setDeleteTarget] = useState<GlobalSave | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [downloadingIds, setDownloadingIds] = useState<ReadonlySet<number>>(EMPTY_SELECTION);
  const [promotingIds, setPromotingIds] = useState<ReadonlySet<number>>(EMPTY_SELECTION);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const autoPages = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setQueryText(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const viewKey = `${scopeId ?? ""}|${queryText}|${filter}`;
  useEffect(() => {
    setSelectedIds(EMPTY_SELECTION);
  }, [viewKey]);

  const query = useInfiniteQuery({
    queryKey: qk.saves.global({ game: scopeId, q: queryText, filter }),
    queryFn: ({ pageParam }) =>
      api.listGlobalSaves({
        ...saveFilterParams(filter),
        gameId: scopeId,
        q: queryText,
        cursor: pageParam,
        limit: PAGE_SIZE,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: GlobalSavePage) => last.nextCursor ?? undefined,
  });

  // A stable count of the conflicts that need a decision. It is a page, not a
  // total: the chip shows "50+" when the API has more than one page of them.
  const conflicts = useQuery({
    queryKey: qk.saves.conflicts,
    queryFn: () => api.listGlobalSaves({ conflict: "open", limit: 50 }),
    staleTime: 30_000,
  });
  const conflictCases = useMemo(() => {
    const ids = new Set<number>();
    for (const item of conflicts.data?.items ?? []) {
      if (item.openConflictId !== null) ids.add(item.openConflictId);
    }
    return ids.size;
  }, [conflicts.data]);
  const conflictCount = conflicts.data
    ? `${conflictCases}${conflicts.data.nextCursor ? "+" : ""}`
    : undefined;

  const items = useMemo(
    () => visibleSaves(query.data?.pages, filter),
    [query.data?.pages, filter],
  );
  const stats = useMemo(() => savePageStats(items), [items]);
  const split = useMemo(() => splitSaveSelection(items, selectedIds), [items, selectedIds]);
  const selectedCount = split.selected.length;
  const selectedBytes = useMemo(
    () => split.selected.reduce((sum, row) => sum + row.size, 0),
    [split.selected],
  );
  const allSelected = items.length > 0 && items.every((item) => selectedIds.has(item.id));
  const overArchiveLimit = selectedCount > SAVE_ARCHIVE_MAX;
  const overDeleteLimit = split.deletable.length > SAVE_DELETE_MAX;
  const hasFilters = filter !== "all" || queryText !== "" || scopeId !== null;
  const offline = !online;
  const firstLoad = query.isPending && items.length === 0;
  const { fetchNextPage, hasNextPage: hasMore, isFetchingNextPage, isFetchNextPageError } = query;

  useEffect(() => {
    autoPages.current = 0;
  }, [viewKey]);

  // Chain the next page while the sentinel is on screen: a page of pinned rows
  // with no primary, or a short last page, must not leave a dead strip.
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    if (!hasMore || isFetchingNextPage || isFetchNextPageError) return;
    if (autoPages.current >= MAX_AUTO_PAGES) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        if (autoPages.current >= MAX_AUTO_PAGES) return;
        autoPages.current += 1;
        void fetchNextPage();
      },
      { rootMargin: "360px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, isFetchingNextPage, isFetchNextPageError, fetchNextPage, items.length]);

  const describeDelete = (report: SaveDeleteReport) => {
    const parts = [tn(report.deleted.length, "1 save deleted", "{count} saves deleted")];
    if (report.blocked.length > 0) {
      parts.push(tn(report.blocked.length, "1 skipped (open conflict)", "{count} skipped (open conflict)"));
    }
    if (report.missing.length > 0) {
      parts.push(tn(report.missing.length, "1 already gone", "{count} already gone"));
    }
    push({
      title: report.deleted.length > 0 ? t("Saves deleted") : t("Nothing was deleted"),
      description: parts.join(" · "),
      tone: report.deleted.length > 0 ? "success" : "danger",
    });
  };

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: qk.saves.root }),
      queryClient.invalidateQueries({ queryKey: qk.cloudSaveStatus.root }),
    ]);
  };

  const deleteIds = async (ids: number[]) => {
    const report = await api.deleteSaves(ids);
    await invalidate();
    if (report.blocked.length > 0) {
      await queryClient.invalidateQueries({ queryKey: qk.saves.conflicts });
    }
    return report;
  };

  const removeOne = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const report = await deleteIds([deleteTarget.id]);
      describeDelete(report);
      setDeleteTarget(null);
      setSelectedIds((current) => {
        const next = new Set(current);
        next.delete(deleteTarget.id);
        return next;
      });
    } catch (cause) {
      push({
        title: t("Could not delete the save"),
        description: errorMessage(cause),
        tone: "danger",
      });
    } finally {
      setDeleting(false);
    }
  };

  const removeSelected = async () => {
    if (batchDeleting) return;
    const ids = split.deletable.map((row) => row.id).slice(0, SAVE_DELETE_MAX);
    if (ids.length === 0) return;
    setBatchDeleting(true);
    try {
      const report = await deleteIds(ids);
      describeDelete(report);
      setSelectedIds(EMPTY_SELECTION);
      setBatchOpen(false);
    } catch (cause) {
      push({
        title: t("Could not delete the saves"),
        description: errorMessage(cause),
        tone: "danger",
      });
    } finally {
      setBatchDeleting(false);
    }
  };

  const archiveSelected = async () => {
    if (archiving || selectedCount === 0) return;
    const ids = split.selected.map((row) => row.id).slice(0, SAVE_ARCHIVE_MAX);
    setArchiving(true);
    try {
      await api.archiveSaves(ids);
      push(
        USING_MOCKS
          ? {
              title: t("Demo build"),
              description: t("The archive is a placeholder; a real server streams the .zip."),
            }
          : {
              title: t("Saves downloaded"),
              description: tn(ids.length, "1 archive in the .zip.", "{count} archives in the .zip."),
              tone: "success",
            },
      );
    } catch (cause) {
      push({
        title: t("Could not download the archive"),
        description: errorMessage(cause),
        tone: "danger",
      });
    } finally {
      setArchiving(false);
    }
  };

  const download = async (save: GlobalSave) => {
    if (downloadingIds.has(save.id)) return;
    setDownloadingIds((current) => new Set(current).add(save.id));
    try {
      await api.downloadSave(save.id);
      if (USING_MOCKS) {
        push({
          title: t("Demo build"),
          description: t("The archive is a placeholder; a real server streams the .zip."),
        });
      }
    } catch (cause) {
      push({
        title: t("Download did not start"),
        description: errorMessage(cause),
        tone: "danger",
      });
    } finally {
      setDownloadingIds((current) => {
        const next = new Set(current);
        next.delete(save.id);
        return next;
      });
    }
  };

  /** Rewrite every cached save list so the pointer moves before the server answers. */
  const movePrimary = (gameId: number, snapshotId: number | null) => {
    queryClient.setQueriesData<unknown>({ queryKey: qk.saves.root }, (current: unknown) => {
      const rewrite = (rows: unknown) => {
        if (!Array.isArray(rows)) return rows;
        if (!rows.every((row) => typeof (row as { id?: unknown })?.id === "number")) return rows;
        const typed = rows as { id: number; gameId?: number; isPrimary?: boolean; pinned?: boolean }[];
        return snapshotId === null ? unpromoteRows(typed, gameId) : promoteRows(typed, gameId, snapshotId);
      };
      if (Array.isArray(current)) return rewrite(current);
      if (current && typeof current === "object" && Array.isArray((current as { pages?: unknown }).pages)) {
        const data = current as { pages: GlobalSavePage[] };
        return {
          ...data,
          pages: data.pages.map((page) => ({ ...page, items: rewrite(page.items) as GlobalSave[] })),
        };
      }
      return current;
    });
  };

  const markPromoting = (id: number, active: boolean) => {
    setPromotingIds((current) => {
      const next = new Set(current);
      if (active) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const promote = useMutation({
    mutationFn: (save: GlobalSave) => api.promoteSave(save.id),
    onMutate: async (save) => {
      await queryClient.cancelQueries({ queryKey: qk.saves.root });
      const previous = queryClient.getQueriesData({ queryKey: qk.saves.root });
      movePrimary(save.gameId, save.id);
      markPromoting(save.id, true);
      return { previous };
    },
    onError: (cause, _save, context) => {
      for (const [key, value] of context?.previous ?? []) {
        queryClient.setQueryData(key, value);
      }
      push({
        title: t("Could not set the primary save"),
        description: errorMessage(cause),
        tone: "danger",
      });
    },
    onSuccess: (_result, save) => {
      push({
        title: t("Primary save set"),
        description: `${save.gameTitle} · ${save.label}`,
        tone: "success",
      });
    },
    onSettled: async (_result, _cause, save) => {
      markPromoting(save.id, false);
      await invalidate();
    },
  });

  const unpromote = useMutation({
    mutationFn: (save: GlobalSave) => api.unpromoteSave(save.id),
    onMutate: async (save) => {
      await queryClient.cancelQueries({ queryKey: qk.saves.root });
      const previous = queryClient.getQueriesData({ queryKey: qk.saves.root });
      movePrimary(save.gameId, null);
      markPromoting(save.id, true);
      return { previous };
    },
    onError: (cause, _save, context) => {
      for (const [key, value] of context?.previous ?? []) {
        queryClient.setQueryData(key, value);
      }
      push({
        title: t("Could not clear the primary save"),
        description: errorMessage(cause),
        tone: "danger",
      });
    },
    onSuccess: (_result, save) => {
      push({
        title: t("Primary save cleared"),
        description: `${save.gameTitle} · ${save.label}`,
        tone: "success",
      });
    },
    onSettled: async (_result, _cause, save) => {
      markPromoting(save.id, false);
      await invalidate();
    },
  });

  const clearScope = () => {
    const next = new URLSearchParams(params);
    next.delete("gameId");
    setParams(next, { replace: true });
  };

  const clearFilters = () => {
    setFilter("all");
    setSearch("");
    if (scopeId !== null) clearScope();
  };

  const toggleRow = (id: number, next: boolean) => {
    setSelectedIds((current) => {
      const updated = new Set(current);
      if (next) updated.add(id);
      else updated.delete(id);
      return updated;
    });
  };

  const toggleAll = (next: boolean) => {
    setSelectedIds(next ? new Set(items.map((item) => item.id)) : EMPTY_SELECTION);
  };

  const retry = () => {
    void query.refetch();
    void conflicts.refetch();
  };

  return (
    <div className="page page-in">
      <PageHeader
        title={t("Saves")}
        meta={
          firstLoad ? (
            <span>{t("Loading saves")}</span>
          ) : (
            <>
              <span className="num">{tn(stats.count, "1 save loaded", "{count} saves loaded")}</span>
              {stats.games > 0 && (
                <span className="num">{tn(stats.games, "1 game", "{count} games")}</span>
              )}
              {stats.bytes > 0 && <span className="num">{formatBytes(stats.bytes)}</span>}
              {conflictCases > 0 && (
                <span className="inline-flex items-center gap-1.5 text-warn">
                  <AlertTriangle className="size-3.5" aria-hidden="true" />
                  {tn(conflictCases, "1 open conflict", "{count} open conflicts")}
                </span>
              )}
            </>
          )
        }
        actions={
          <Button
            variant="ghost"
            size="sm"
            icon={<RefreshCw className="size-3.5" aria-hidden="true" />}
            loading={query.isFetching && !query.isFetchingNextPage}
            onClick={retry}
          >
            {t("Refresh")}
          </Button>
        }
      />

      {!online && (
        <div
          className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-l-2 border-warn bg-warn/[0.06] px-3 py-2"
          role="status"
        >
          <CloudOff className="size-3.5 shrink-0 text-warn" aria-hidden="true" />
          <p className="text-label text-ink-2">
            {t("Offline. Loaded saves stay visible; actions resume with the connection.")}
          </p>
          <Button variant="ghost" size="sm" className="ms-auto" onClick={retry}>
            {t("Try again")}
          </Button>
        </div>
      )}

      <div className="sticky top-0 z-20 -mx-[var(--page-x)] mt-5 border-b border-line bg-bg px-[var(--page-x)] py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[12rem] flex-1 sm:max-w-[320px]">
            <Search
              className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3"
              aria-hidden="true"
            />
            <Input
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("Search game, label or file")}
              aria-label={t("Search saves")}
              className="h-9 ps-8 pe-8"
            />
            {search !== "" && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label={t("Clear search")}
                className="absolute end-1.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-[var(--r-xs)] text-ink-3 transition-colors hover:text-ink"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div
            className="nav-scroll flex min-w-0 items-center gap-1.5 overflow-x-auto"
            role="group"
            aria-label={t("Filter saves")}
          >
            {scopeId !== null && (
              <button
                type="button"
                onClick={clearScope}
                aria-label={t("Clear the game filter")}
                className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[var(--r-sm)] border border-signal/60 bg-signal/12 px-2 text-meta text-signal-text transition-colors hover:border-signal"
              >
                <span className="max-w-[14ch] truncate">
                  {scopeGame.data?.title ?? t("This game")}
                </span>
                <X className="size-3" aria-hidden="true" />
              </button>
            )}
            {SAVE_FILTERS.map((entry) => (
              <FilterChip
                key={entry}
                active={filter === entry}
                label={filterLabel(entry)}
                count={entry === "conflicts" ? conflictCount : undefined}
                onClick={() => setFilter(entry)}
              />
            ))}
          </div>

          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="ms-auto flex h-7 items-center gap-1 text-label text-ink-3 transition-colors hover:text-ink"
            >
              <X className="size-3.5" aria-hidden="true" />
              {t("Clear all")}
            </button>
          )}
        </div>

        {selectedCount > 0 && (
          <div
            className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-2"
            role="region"
            aria-label={t("Selection actions")}
          >
            <span className="num text-label text-ink">
              {tn(selectedCount, "1 selected", "{count} selected")}
            </span>
            <span className="num text-micro text-ink-3">{formatBytes(selectedBytes)}</span>
            {(overArchiveLimit || overDeleteLimit) && (
              <span className="text-meta text-warn">
                {t("Up to {archive} per .zip and {del} per delete", {
                  archive: SAVE_ARCHIVE_MAX,
                  del: SAVE_DELETE_MAX,
                })}
              </span>
            )}
            <div className="ms-auto flex flex-wrap items-center gap-2">
              <Button
                variant="default"
                size="sm"
                icon={<FileArchive className="size-3.5" aria-hidden="true" />}
                loading={archiving}
                disabled={offline || overArchiveLimit}
                title={
                  overArchiveLimit
                    ? t("At most {count} saves fit in one archive", { count: SAVE_ARCHIVE_MAX })
                    : t("Download the selected saves as one .zip")
                }
                onClick={() => void archiveSelected()}
              >
                {t("Download .zip")}
              </Button>
              <Button
                variant="danger"
                size="sm"
                icon={<Trash2 className="size-3.5" aria-hidden="true" />}
                disabled={offline || overDeleteLimit || split.deletable.length === 0}
                title={
                  overDeleteLimit
                    ? t("At most {count} saves per delete", { count: SAVE_DELETE_MAX })
                    : split.deletable.length === 0
                      ? t("Open conflicts block every selected save")
                      : t("Delete the selected saves")
                }
                onClick={() => setBatchOpen(true)}
              >
                {t("Delete")}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setSelectedIds(EMPTY_SELECTION)}>
                {t("Clear")}
              </Button>
            </div>
          </div>
        )}
      </div>

      {query.isError && items.length > 0 && (
        <div
          className="mt-3 flex flex-wrap items-center justify-between gap-2 border-l-2 border-danger/60 pl-3"
          role="alert"
        >
          <p className="text-label text-ink-2">
            {t("Could not refresh the list.")} {errorMessage(query.error)}
          </p>
          <Button variant="ghost" size="sm" onClick={retry}>
            {t("Try again")}
          </Button>
        </div>
      )}

      {firstLoad ? (
        <LedgerSkeleton />
      ) : query.isError && items.length === 0 ? (
        !online ? (
          <div className="mt-8">
            <EmptyState
              title={t("No connection")}
              description={t("The saves already loaded stay visible offline. Reconnect to load this list.")}
            >
              <Button variant="default" onClick={retry}>
                {t("Try again")}
              </Button>
            </EmptyState>
          </div>
        ) : (
          <div className="mt-8">
            <ErrorState
              title={t("Saves did not load")}
              message={errorMessage(query.error)}
              onRetry={retry}
            />
          </div>
        )
      ) : items.length === 0 ? (
        <div className="mt-8 flex flex-col gap-4">
          {query.isFetchingNextPage ? (
            <LedgerSkeleton />
          ) : (
            <EmptyState
              title={hasFilters ? t("No saves match this filter") : t("No saves yet")}
              description={
                hasFilters
                  ? t("Nothing on this shelf. Clear the filter to see every save on the server.")
                  : t("Manual uploads and desktop sessions land here, newest first.")
              }
            >
              {hasFilters ? (
                <Button variant="default" onClick={clearFilters}>
                  {t("Clear filters")}
                </Button>
              ) : (
                <Link
                  to="/library"
                  className="inline-flex h-9 items-center rounded-[var(--r-sm)] border border-line-2 bg-surface px-3.5 text-body text-ink transition-colors hover:border-ink-3 hover:bg-surface-2"
                >
                  {t("Open the library")}
                </Link>
              )}
            </EmptyState>
          )}
        </div>
      ) : (
        <section className="mt-2" aria-label={t("Saves")}>
          <div className="flex items-center gap-3 border-b border-line py-2">
            <Checkbox
              checked={allSelected}
              onCheckedChange={toggleAll}
              label={t("Select every loaded save")}
            />
            <span className="hidden w-6 sm:block" aria-hidden="true" />
            <span className="text-micro uppercase tracking-[0.08em] text-ink-3">{t("Save")}</span>
            <span className="ms-auto text-micro uppercase tracking-[0.08em] text-ink-3">
              {t("Actions")}
            </span>
          </div>
          <ul>
            {items.map((save, index) => (
              <SaveRow
                key={save.id}
                save={save}
                index={index + 1}
                selected={selectedIds.has(save.id)}
                disabled={offline}
                desktop={desktop}
                promoting={promotingIds.has(save.id)}
                downloading={downloadingIds.has(save.id)}
                onSelect={(next) => toggleRow(save.id, next)}
                onPromote={() => promote.mutate(save)}
                onUnpromote={() => unpromote.mutate(save)}
                onDownload={() => void download(save)}
                onDelete={() => setDeleteTarget(save)}
              />
            ))}
          </ul>

          <div ref={sentinelRef} className="flex flex-col items-center gap-2 py-5">
            {hasMore ? (
              <Button
                variant="ghost"
                size="sm"
                loading={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
              >
                {query.isFetchingNextPage ? t("Loading more saves") : t("Load more")}
              </Button>
            ) : (
              <span className="text-micro uppercase tracking-[0.08em] text-ink-3">
                {t("Every save loaded")}
              </span>
            )}
            {query.isFetchNextPageError && (
              <p className="flex flex-wrap items-center gap-2 text-label text-ink-2" role="alert">
                {errorMessage(query.error)}
                <Button variant="ghost" size="sm" onClick={() => void query.fetchNextPage()}>
                  {t("Try again")}
                </Button>
              </p>
            )}
          </div>
        </section>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={t("Delete this save?")}
        description={
          deleteTarget
            ? `${deleteTarget.gameTitle} · ${deleteTarget.label} · ${formatBytes(deleteTarget.size)}. ${
                deleteTarget.isPrimary
                  ? t("The archive is deleted and the primary pointer is cleared.")
                  : t("The archive is deleted for good.")
              }`
            : ""
        }
        confirmLabel={t("Delete save")}
        loading={deleting}
        onConfirm={() => void removeOne()}
      />

      <Dialog
        open={batchOpen}
        onOpenChange={(open) => {
          if (!open) setBatchOpen(false);
        }}
        title={t("Delete the selected saves?")}
        description={t("Archives are removed from the server; the desktop app cannot restore them.")}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setBatchOpen(false)}>
              {t("Cancel")}
            </Button>
            <Button
              variant="danger"
              loading={batchDeleting}
              disabled={split.deletable.length === 0}
              onClick={() => void removeSelected()}
            >
              {split.deletable.length > 0
                ? tn(split.deletable.length, "Delete 1 save", "Delete {count} saves")
                : t("Delete")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {split.deletable.length > 0 && (
            <p className="text-label text-ink-2">
              {tn(split.deletable.length, "1 save will be removed.", "{count} saves will be removed.")}
            </p>
          )}
          {split.blocked.length > 0 && (
            <div className="border-l-2 border-warn bg-warn/[0.05] px-3 py-2">
              <p className="flex items-start gap-2 text-label text-ink-2">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden="true" />
                <span>
                  {tn(
                    split.blocked.length,
                    "1 save is skipped because an open conflict still names it:",
                    "{count} saves are skipped because an open conflict still names them:",
                  )}
                </span>
              </p>
              <ul className="mt-1.5 flex flex-col gap-1 ps-5 text-meta text-ink-3">
                {split.blocked.map((row) => (
                  <li key={row.id} className="truncate">
                    {row.gameTitle} · {row.label}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}
