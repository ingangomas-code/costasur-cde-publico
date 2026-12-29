import type { NotificationsResponse, NotificationView } from "@cde/shared";

/** Texto de la burbuja de la campana: nada si no hay pendientes, «9+» a partir de diez. */
export function unreadBadge(count: number | null | undefined): string | null {
  const value = Math.max(0, Math.floor(Number(count) || 0));
  if (value === 0) return null;
  return value > 9 ? "9+" : String(value);
}

/** Marca una como leída en la caché sin esperar la recarga (la primera lectura se conserva). */
export function applyReadOne(
  data: NotificationsResponse,
  updated: NotificationView,
): NotificationsResponse {
  const previous = data.notifications.find((item) => item.id === updated.id);
  const wasUnread = previous ? !previous.read_at : false;
  return {
    ...data,
    notifications: data.notifications.map((item) =>
      item.id === updated.id ? { ...item, read_at: item.read_at ?? updated.read_at } : item,
    ),
    unreadCount: wasUnread ? Math.max(0, data.unreadCount - 1) : data.unreadCount,
  };
}

export function applyReadAll(data: NotificationsResponse, readAt: string): NotificationsResponse {
  return {
    ...data,
    notifications: data.notifications.map((item) => ({ ...item, read_at: item.read_at ?? readAt })),
    unreadCount: 0,
  };
}

/** Icono de Material Symbols por tipo (los tipos los fija la BD en sus triggers). */
export function notificationIcon(type: string, title = ""): string {
  // Un rechazo o una devolución nunca lleva el icono verde de verificado.
  if (/rechaz|devuel|no es posible|paraliz/i.test(title)) return "cancel";
  if (type.includes("calendar")) return "calendar_month";
  if (type.includes("survey")) return "straighten";
  if (type.includes("boundary")) return "fence";
  if (type.includes("modification")) return "edit_document";
  if (type.includes("works_registration")) return "assignment_turned_in";
  if (type.includes("supervisor")) return "engineering";
  if (type.includes("enforcement")) return "gavel";
  if (type.includes("incident")) return "error";
  if (type.includes("review")) return "rate_review";
  if (type.includes("license")) return "verified";
  if (type.includes("governance")) return "account_balance";
  if (type.includes("document")) return "description";
  if (type.includes("request")) return "assignment";
  return "notifications_active";
}

/**
 * Enlace al expediente, si la notificación tiene uno: dentro del área desde la que se mira
 * (cada portal tiene su ruta de detalle); null si el área no tiene vista de expediente.
 */
export function notificationHref(
  notification: Pick<NotificationView, "project_id">,
  projectPath: ((projectId: string) => string) | null,
): string | null {
  if (!notification.project_id || !projectPath) return null;
  return projectPath(notification.project_id);
}

/** Ruta de detalle de expediente por área (base de la URL actual). */
const PROJECT_ROUTES: Record<string, string> = {
  "/admin": "/admin/proyectos/:id",
  "/control-obras": "/control-obras/proyectos/:id",
  "/revision-tecnica": "/revision-tecnica/proyectos/:id",
  "/propietario": "/propietario/mis-propiedades/:id",
};

const DEPARTMENT_BASES = [
  "/legal",
  "/electrica",
  "/hidrosanitaria",
  "/paisajismo",
  "/mensura",
  "/seguridad",
];

export function projectPathForArea(pathname: string): ((projectId: string) => string) | null {
  const base = `/${pathname.split("/")[1] ?? ""}`;
  const template =
    PROJECT_ROUTES[base] ?? (DEPARTMENT_BASES.includes(base) ? `${base}/proyectos/:id` : null);
  return template ? (id) => template.replace(":id", id) : null;
}
