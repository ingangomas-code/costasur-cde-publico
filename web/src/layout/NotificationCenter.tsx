import { Link, useLocation } from "react-router-dom";
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
  type Notification,
} from "../features/notifications/api";
import {
  notificationHref,
  notificationIcon,
  projectPathForArea,
  unreadBadge,
} from "../features/notifications/logic";
import { formatDateTime } from "../features/governance/labels";
import { errorMessage } from "../lib/api";
import { cn, EmptyState, ErrorState, Icon, IconButton, SkeletonText, useToast } from "../ui";
import { usePopover } from "./usePopover";

/**
 * Centro de notificaciones (NotificationCenter del MVP): campana con el contador real de no
 * leídas, las más recientes, marcar una o todas y enlace al expediente si lo hay. Las
 * notificaciones las generan triggers y funciones SQL; la UI solo las lee y las marca.
 */
export function NotificationCenter() {
  const { open, setOpen, containerRef, triggerRef } = usePopover();
  const notifications = useNotifications();
  const markOne = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const toast = useToast();
  const { pathname } = useLocation();
  const projectPath = projectPathForArea(pathname);

  const items = notifications.data?.notifications ?? [];
  const unread = notifications.data?.unreadCount ?? 0;
  const badge = unreadBadge(unread);

  const fail = (error: unknown) =>
    toast.show({
      tone: "error",
      title: "No se pudo actualizar la notificación",
      description: errorMessage(error),
    });

  const read = (item: Notification) => {
    if (!item.read_at) markOne.mutate(item.id, { onError: fail });
  };

  const readAll = () =>
    markAll.mutate(undefined, {
      onSuccess: ({ updated }) =>
        toast.show({
          tone: "success",
          title: updated === 1 ? "1 notificación marcada" : `${updated} notificaciones marcadas`,
        }),
      onError: fail,
    });

  return (
    <div ref={containerRef} className="relative">
      <IconButton
        ref={triggerRef}
        icon="notifications"
        label={unread ? `Notificaciones (${unread} sin leer)` : "Notificaciones"}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      {badge && (
        <span
          aria-hidden
          data-testid="notification-badge"
          className="pointer-events-none absolute top-0.5 right-0 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[11px] font-semibold text-white"
        >
          {badge}
        </span>
      )}
      {open && (
        <div
          role="dialog"
          aria-label="Notificaciones"
          className="absolute top-full right-0 z-40 mt-2 w-[min(24rem,calc(100vw-1.5rem))] animate-enter overflow-hidden rounded-panel bg-surface text-ink-soft shadow-e2"
        >
          <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <p className="text-heading text-ink">Notificaciones</p>
              <p className="text-xs text-muted">
                {unread ? `${unread} pendientes de lectura` : "Todo al día"}
              </p>
            </div>
            <div className="flex items-center gap-1">
              {unread > 0 && (
                <button
                  type="button"
                  onClick={readAll}
                  disabled={markAll.isPending}
                  className="rounded-full px-3 py-1.5 text-caption font-medium text-accent-strong hover:bg-accent-soft disabled:opacity-50"
                >
                  Marcar todas
                </button>
              )}
              <IconButton
                icon="refresh"
                label="Actualizar notificaciones"
                size="sm"
                onClick={() => void notifications.refetch()}
              />
            </div>
          </div>
          <div className="max-h-[60dvh] overflow-y-auto">
            {notifications.isLoading && <SkeletonText className="p-4" />}
            {notifications.error ? (
              <ErrorState
                error={notifications.error}
                compact
                onRetry={() => void notifications.refetch()}
              />
            ) : null}
            {notifications.isSuccess && items.length === 0 && (
              <EmptyState compact icon="notifications_off" title="No tienes notificaciones" />
            )}
            <ul>
              {items.map((item) => (
                <NotificationItem
                  key={item.id}
                  item={item}
                  href={notificationHref(item, projectPath)}
                  onRead={() => read(item)}
                  onNavigate={() => {
                    read(item);
                    setOpen(false);
                  }}
                />
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

interface NotificationItemProps {
  item: Notification;
  href: string | null;
  onRead: () => void;
  onNavigate: () => void;
}

function NotificationItem({ item, href, onRead, onNavigate }: NotificationItemProps) {
  const unread = !item.read_at;
  return (
    <li
      className={cn(
        "flex gap-3 border-b border-line px-5 py-3.5 last:border-0",
        unread && "bg-accent-soft/50",
      )}
    >
      <Icon
        name={notificationIcon(item.notification_type, item.title)}
        size={20}
        className={cn("mt-0.5 shrink-0", unread ? "text-accent" : "text-subtle")}
      />
      <div className="min-w-0 flex-1">
        <p className="flex items-start justify-between gap-2 text-sm font-medium text-ink">
          <span>{item.title}</span>
          {unread && (
            <span
              className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-mid"
              role="img"
              aria-label="Sin leer"
            />
          )}
        </p>
        <p className="mt-0.5 text-label font-normal text-muted">{item.body}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="text-muted">{formatDateTime(item.created_at)}</span>
          {href && (
            <Link
              to={href}
              onClick={onNavigate}
              className="font-medium text-accent-strong hover:underline"
            >
              Ver expediente
            </Link>
          )}
          {unread && (
            <button
              type="button"
              onClick={onRead}
              className="font-semibold text-muted hover:text-ink-soft"
            >
              Marcar como leída
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
