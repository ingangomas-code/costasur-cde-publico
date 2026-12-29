import type { NotificationsResponse, NotificationView } from "@cde/shared";
import { describe, expect, it } from "vitest";
import {
  applyReadAll,
  applyReadOne,
  notificationHref,
  notificationIcon,
  projectPathForArea,
  unreadBadge,
} from "./logic";

function notification(id: string, read_at: string | null = null): NotificationView {
  return {
    id,
    user_id: "u1",
    project_id: null,
    notification_type: "calendar_activity",
    title: `Aviso ${id}`,
    body: "Cuerpo",
    read_at,
    created_at: "2026-11-14T10:00:00.000Z",
  };
}

const page = (items: NotificationView[], unreadCount: number): NotificationsResponse => ({
  notifications: items,
  unreadCount,
  nextCursor: null,
});

describe("contador de notificaciones", () => {
  it("no muestra burbuja sin pendientes y satura en 9+", () => {
    expect(unreadBadge(0)).toBeNull();
    expect(unreadBadge(undefined)).toBeNull();
    expect(unreadBadge(-3)).toBeNull();
    expect(unreadBadge(1)).toBe("1");
    expect(unreadBadge(9)).toBe("9");
    expect(unreadBadge(10)).toBe("9+");
    expect(unreadBadge(250)).toBe("9+");
  });

  it("marcar una resta solo si estaba sin leer y conserva la primera lectura", () => {
    const data = page([notification("a"), notification("b", "2026-11-01T00:00:00.000Z")], 12);
    const once = applyReadOne(data, notification("a", "2026-11-14T11:00:00.000Z"));
    expect(once.unreadCount).toBe(11);
    expect(once.notifications[0]?.read_at).toBe("2026-11-14T11:00:00.000Z");

    const again = applyReadOne(once, notification("a", "2026-11-14T12:00:00.000Z"));
    expect(again.unreadCount).toBe(11);
    expect(again.notifications[0]?.read_at).toBe("2026-11-14T11:00:00.000Z");

    const old = applyReadOne(again, notification("b", "2026-11-14T12:00:00.000Z"));
    expect(old.unreadCount).toBe(11);
    expect(old.notifications[1]?.read_at).toBe("2026-11-01T00:00:00.000Z");
  });

  it("marcar todas deja el contador en cero sin pisar lecturas previas", () => {
    const data = page([notification("a"), notification("b", "2026-11-01T00:00:00.000Z")], 4);
    const all = applyReadAll(data, "2026-11-14T13:00:00.000Z");
    expect(all.unreadCount).toBe(0);
    expect(all.notifications.map((item) => item.read_at)).toEqual([
      "2026-11-14T13:00:00.000Z",
      "2026-11-01T00:00:00.000Z",
    ]);
  });
});

describe("enlace al expediente", () => {
  it("usa la ruta de detalle del área actual", () => {
    const withProject = { project_id: "p1" };
    expect(notificationHref(withProject, projectPathForArea("/admin/mapa"))).toBe(
      "/admin/proyectos/p1",
    );
    expect(notificationHref(withProject, projectPathForArea("/legal/calendario"))).toBe(
      "/legal/proyectos/p1",
    );
    expect(notificationHref(withProject, projectPathForArea("/propietario"))).toBe(
      "/propietario/mis-propiedades/p1",
    );
  });

  it("no enlaza sin expediente o en áreas sin vista de detalle", () => {
    expect(notificationHref({ project_id: null }, projectPathForArea("/admin"))).toBeNull();
    expect(notificationHref({ project_id: "p1" }, projectPathForArea("/gobernanza"))).toBeNull();
  });
});

describe("icono de la notificación", () => {
  it("un rechazo nunca lleva el icono de verificado", () => {
    expect(notificationIcon("license_extension", "Prórroga aprobada")).toBe("verified");
    expect(notificationIcon("license_extension", "Prórroga rechazada")).toBe("cancel");
    expect(notificationIcon("survey", "Inspección de Mensura reprogramada")).toBe("straighten");
  });
});
