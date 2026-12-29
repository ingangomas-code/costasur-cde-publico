// Notificaciones: listar, marcar una y marcar todas. Usa un usuario nuevo (creado por
// solicitud de gobernanza) para no alterar las notificaciones de las personas demo.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type { FastifyInstance } from "fastify";
import { as, MISSING_ID, P, openHarnessC, type HarnessC } from "./helpers-c.js";

let h: HarnessC;
let app: FastifyInstance;
let userId: string;

const post = (persona: string, url: string, payload?: Record<string, unknown>) =>
  app.inject({ method: "POST", url, headers: as(persona), ...(payload ? { payload } : {}) });

before(async () => {
  h = await openHarnessC();
  app = h.app;
  // Alta aprobada → el nuevo usuario recibe un aviso; luego un rol aprobado → segundo aviso.
  const created = await post(P.legal, "/api/governance/requests", {
    requestType: "new_user",
    targetEmail: `avisos.${randomUUID()}@costasur.test`,
    targetDisplayName: "Usuario con avisos",
  });
  const approved = await post(
    P.gobernanza,
    `/api/governance/requests/${created.json().request.id}/resolve`,
    { status: "approved" },
  );
  userId = approved.json().request.target_user_id;
  const role = await post(P.legal, "/api/governance/requests", {
    requestType: "role_assignment",
    targetUserId: userId,
    targetRole: "contratista",
  });
  await post(P.gobernanza, `/api/governance/requests/${role.json().request.id}/resolve`, {
    status: "approved",
  });
});
after(async () => {
  await h.close();
});

describe("notificaciones", () => {
  let firstId: string;

  it("lista las propias con el conteo de no leídas", async () => {
    const res = await app.inject({ method: "GET", url: "/api/notifications", headers: as(userId) });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.notifications.length, 2);
    assert.equal(body.unreadCount, 2);
    assert.ok(body.notifications.every((n: { user_id: string }) => n.user_id === userId));
    firstId = body.notifications[0].id;

    const page = await app.inject({
      method: "GET",
      url: "/api/notifications?limit=1",
      headers: as(userId),
    });
    assert.equal(page.json().notifications.length, 1);
    const next = await app.inject({
      method: "GET",
      url: `/api/notifications?limit=1&cursor=${page.json().nextCursor}`,
      headers: as(userId),
    });
    assert.notEqual(next.json().notifications[0].id, page.json().notifications[0].id);
    assert.equal(next.json().nextCursor, null);
  });

  it("marca una como leída (idempotente) y nadie más puede marcarla (404)", async () => {
    const other = await post(P.owner, `/api/notifications/${firstId}/read`);
    assert.equal(other.statusCode, 404);
    const read = await post(userId, `/api/notifications/${firstId}/read`);
    assert.equal(read.statusCode, 200);
    const readAt = read.json().notification.read_at;
    assert.ok(readAt);
    const again = await post(userId, `/api/notifications/${firstId}/read`);
    assert.equal(again.json().notification.read_at, readAt, "conserva la primera lectura");

    const unread = await app.inject({
      method: "GET",
      url: "/api/notifications?unread=true",
      headers: as(userId),
    });
    assert.equal(unread.json().notifications.length, 1);
    assert.equal(unread.json().unreadCount, 1);
  });

  it("marca todas como leídas", async () => {
    const res = await post(userId, "/api/notifications/read-all");
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().updated, 1);
    const list = await app.inject({
      method: "GET",
      url: "/api/notifications",
      headers: as(userId),
    });
    assert.equal(list.json().unreadCount, 0);
    assert.equal((await post(userId, "/api/notifications/read-all")).json().updated, 0);
  });

  it("401 sin sesión, 400 con id inválido, 404 si no existe", async () => {
    assert.equal((await app.inject({ method: "GET", url: "/api/notifications" })).statusCode, 401);
    assert.equal((await post(userId, "/api/notifications/no-es-uuid/read")).statusCode, 400);
    assert.equal((await post(userId, `/api/notifications/${MISSING_ID}/read`)).statusCode, 404);
    const badQuery = await app.inject({
      method: "GET",
      url: "/api/notifications?unread=quizas",
      headers: as(userId),
    });
    assert.equal(badQuery.statusCode, 400);
  });
});
