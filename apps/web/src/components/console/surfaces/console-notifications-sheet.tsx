import { formatDate } from "@/lib/format";
import { formatRelativeTime, t } from "@/lib/i18n";
import type { AppNotification } from "@/lib/types";
import { Glyph } from "@/components/big-picture/glyphs";
import { OverlayRow, OverlayShell } from "@/components/big-picture/overlays";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Console time label (M5 C.2): relative while it is fresh ("2 h ago"), an
 * absolute date once it is a week old. At ten feet nobody should have to divide
 * "43 days ago" by seven to place an update.
 */
export function notificationTime(iso: string, now = Date.now()): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  return now - then >= WEEK_MS ? formatDate(iso) : formatRelativeTime(iso, now);
}

export function notificationCopy(item: AppNotification): { title: string; detail: string } {
  const actor = item.actor?.username ?? t("Someone");
  switch (item.kind) {
    case "friend_request":
      return {
        title: t("{name} sent you a friend request", { name: actor }),
        detail: t("Friend request"),
      };
    case "friend_accepted":
      return {
        title: t("{name} accepted your friend request", { name: actor }),
        detail: t("Friends"),
      };
    case "friend_achievement":
      return {
        title: item.achievement?.name
          ? t("{name} unlocked {achievement}", { name: actor, achievement: item.achievement.name })
          : t("{name} unlocked an achievement", { name: actor }),
        detail: item.game?.title ?? t("Achievement"),
      };
    case "collection_share":
      return {
        title: t("{name} shared a collection with you", { name: actor }),
        detail: t("Open collections"),
      };
  }
}

/**
 * Console-native Notifications sheet.
 *
 * Accessible from the SystemBar avatar or Quick Actions. One scrolling list, no
 * cap and no "showing x of y": a ten-foot reader scrolls with the pad. Titles
 * take two lines, details stay one. `A` marks read and jumps to the related
 * Console surface (never a desktop route), `B` closes and restores exact focus.
 */
export function ConsoleNotificationsSheet({
  active,
  onChoose,
  onHighlight,
  online,
  notifications,
  unreadCount,
  loading,
  error,
  onRetry,
  ...shell
}: {
  active: number;
  onChoose: (index: number) => void;
  onHighlight: (index: number) => void;
  online: boolean;
  notifications: readonly AppNotification[];
  unreadCount: number;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
} & Omit<Parameters<typeof OverlayShell>[0], "children" | "title" | "subtitle">) {
  const subtitle = online
    ? t("Recent activity from your library and friends.")
    : t("Offline · Connect to check notifications.");

  return (
    <OverlayShell title={t("Notifications")} subtitle={subtitle} {...shell}>
      {!online && notifications.length === 0 ? (
        <div className="flex flex-col gap-2 px-1 py-1">
          <p className="px-3 py-4 text-center text-bp-body text-ink-3">
            {t("Notifications need a connection to the server.")}
          </p>
          <OverlayRow
            active={active === 0}
            onChoose={() => shell.onClose()}
            onHighlight={() => onHighlight(0)}
            label={t("Back")}
            detail={t("Close")}
          />
        </div>
      ) : loading ? (
        <div className="flex flex-col gap-1" aria-busy="true" aria-label={t("Loading…")}>
          {[0, 1, 2].map((index) => (
            <span key={index} className="h-[52px] w-full animate-pulse bg-surface-2" aria-hidden="true" />
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col gap-2 px-1 py-2">
          <p className="text-bp-meta leading-relaxed text-ink-3">{error}</p>
          <OverlayRow
            active={active === 0}
            onChoose={onRetry}
            onHighlight={() => onHighlight(0)}
            icon={<Glyph name="back" className="size-[calc(var(--bp-u)*26)]" />}
            label={t("Try again")}
            detail={t("Unavailable")}
          />
        </div>
      ) : notifications.length === 0 ? (
        <div className="flex flex-col gap-2 px-1 py-1">
          <p className="px-3 py-4 text-center text-bp-body text-ink-3">{t("No notifications yet.")}</p>
          <OverlayRow
            active={active === 0}
            onChoose={() => shell.onClose()}
            onHighlight={() => onHighlight(0)}
            label={t("Back")}
            detail={t("Close")}
          />
        </div>
      ) : (
        <>
          <ul className="flex flex-col gap-0.5">
            {notifications.map((item, index) => {
              const copy = notificationCopy(item);
              const unread = item.readAt === null;
              return (
                <li key={item.id}>
                  <OverlayRow
                    active={index === active}
                    onChoose={() => onChoose(index)}
                    onHighlight={() => onHighlight(index)}
                    icon={
                      unread ? (
                        <span className="bp-dot" aria-hidden="true" />
                      ) : (
                        <Glyph name="bell" className="size-[calc(var(--bp-u)*24)]" />
                      )
                    }
                    label={copy.title}
                    labelLines={2}
                    detail={copy.detail}
                    trailing={<span className="num">{notificationTime(item.createdAt)}</span>}
                  />
                </li>
              );
            })}
          </ul>
          {unreadCount > 0 && (
            <div className="mt-2 border-t border-line pt-2">
              <OverlayRow
                active={active === notifications.length}
                onChoose={() => onChoose(notifications.length)}
                onHighlight={() => onHighlight(notifications.length)}
                icon={<Glyph name="check" className="size-[calc(var(--bp-u)*24)]" />}
                label={t("Mark all as read")}
                detail={t("{count} unread", { count: unreadCount })}
              />
            </div>
          )}
        </>
      )}
    </OverlayShell>
  );
}
