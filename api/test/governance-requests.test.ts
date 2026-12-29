// Solicitudes de gobernanza por API: alta de usuario, rol y transferencia de titularidad.
// La transferencia usa un activo creado por la prueba (no toca el inventario demo).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type { FastifyInstance } from "fastify";
import { as, MISSING_ID, P, openHarnessC, type HarnessC } from "./helpers-c.js";

let h: HarnessC;
let app: FastifyInstance;

before(async () => {
  h = await openHarnessC();
  app = h.app;
});
after(async () => {
  await h.close();
});

const post = (persona: string, url: string, payload: Record<string, unknown>) =>
  app.inject({ method: "POST", url, headers: as(persona), payload });

const email = () => `solicitud.${randomUUID()}@costasur.test`;

async function newOwner(): Promise<string> {
  const created = await post(P.legal, "/api/governance/requests", {
    requestType: "new_user",
    targetEmail: email(),
    targetDisplayName: "Nuevo titular",
    targetRole: "propietario",
  });
  const resolved = await post(
    P.gobernanza,
    `/api/governance/requests/${created.json().request.id}/resolve`,
    { status: "approved", decisionNote: "Identidad verificada" },
  );
  assert.equal(resolved.statusCode, 200, resolved.body);
  return resolved.json().request.target_user_id;
}

describe("alta de usuario", () => {
  let requestId: string;

  it("Legal la crea (201); el propietario no puede (403)", async () => {
    const res = await post(P.legal, "/api/governance/requests", {
      requestType: "new_user",
      targetEmail: email(),
      targetDisplayName: "Arquitecta externa",
      targetRole: "arquitecto",
      notes: "Colaboradora del estudio",
    });
    assert.equal(res.statusCode, 201, res.body);
    requestId = res.json().request.id;
    assert.equal(res.json().request.status, "submitted");
    assert.equal(res.json().request.requested_by_name, "Legal Demo");

    const owner = await post(P.owner, "/api/governance/requests", {
      requestType: "new_user",
      targetEmail: email(),
      targetDisplayName: "X",
    });
    assert.equal(owner.statusCode, 403);
  });

  it("400 por datos inválidos y 409 por correo existente", async () => {
    const bad = await post(P.legal, "/api/governance/requests", {
      requestType: "new_user",
      targetEmail: "no-es-correo",
    });
    assert.equal(bad.statusCode, 400);
    const badType = await post(P.legal, "/api/governance/requests", { requestType: "borrar" });
    assert.equal(badType.statusCode, 400);
    const duplicate = await post(P.legal, "/api/governance/requests", {
      requestType: "new_user",
      targetEmail: "owner.demo@costasur.com",
      targetDisplayName: "Duplicado",
    });
    assert.equal(duplicate.statusCode, 409);
  });

  it("RLS: quien no la pidió ni gobierna no la ve (404)", async () => {
    const architect = await app.inject({
      method: "GET",
      url: `/api/governance/requests/${requestId}`,
      headers: as(P.architect),
    });
    assert.equal(architect.statusCode, 404);
    const list = await app.inject({
      method: "GET",
      url: "/api/governance/requests?type=new_user&status=submitted",
      headers: as(P.legal),
    });
    assert.ok(list.json().requests.some((r: { id: string }) => r.id === requestId));
    const unauthenticated = await app.inject({ method: "GET", url: "/api/governance/requests" });
    assert.equal(unauthenticated.statusCode, 401);
  });

  it("resolución: 403 a quien no gobierna, 409 sin motivo de rechazo, 200 al aprobar", async () => {
    const url = `/api/governance/requests/${requestId}/resolve`;
    assert.equal((await post(P.legal, url, { status: "approved" })).statusCode, 403);
    assert.equal((await post(P.gobernanza, url, { status: "rejected" })).statusCode, 409);
    assert.equal((await post(P.gobernanza, url, { status: "deleted" })).statusCode, 400);
    const review = await post(P.gobernanza, url, { status: "in_review" });
    assert.equal(review.json().request.status, "in_review");
    const approved = await post(P.gobernanza, url, { status: "approved" });
    assert.equal(approved.statusCode, 200);
    assert.equal(approved.json().request.status, "approved");
    assert.ok(approved.json().request.target_user_id);
    assert.equal((await post(P.gobernanza, url, { status: "approved" })).statusCode, 409);
    assert.equal(
      (
        await post(P.gobernanza, `/api/governance/requests/${MISSING_ID}/resolve`, {
          status: "approved",
        })
      ).statusCode,
      404,
    );
  });
});

describe("transferencia de titularidad (SENSIBLE)", () => {
  it("actualiza el titular del activo y lo deja en su historial", async () => {
    // Activo propio de la prueba, dentro de la transacción revertible del arnés: no altera
    // el inventario demo ni bloquea filas que usen otras pruebas en paralelo.
    const code = `TEST-LOTE-${randomUUID().slice(0, 8)}`;
    await h.query(
      P.gobernanza,
      `insert into public.properties (property_code, property_type, name, data_source)
       values ($1, 'solar', 'Lote de prueba de transferencia', 'Prueba automatizada')`,
      [code],
    );
    const readProperty = async () =>
      (
        await h.query<{ id: string; owner_user_id: string | null; events: number }>(
          P.gobernanza,
          `select p.id, p.owner_user_id,
                  (select count(*)::int from public.property_events e
                   where e.property_id = p.id and e.event_type = 'ownership_change') as events
           from public.properties p where p.property_code = $1`,
          [code],
        )
      )[0]!;
    const before = await readProperty();
    assert.equal(before.owner_user_id, null);
    const propertyId = before.id;
    const firstOwner = await newOwner();
    const secondOwner = await newOwner();

    const architect = await post(P.architect, "/api/governance/requests", {
      requestType: "ownership_transfer",
      targetUserId: firstOwner,
      propertyId,
    });
    assert.equal(architect.statusCode, 403, "el arquitecto no pide transferencias");

    for (const [from, to] of [
      [before.owner_user_id, firstOwner],
      [firstOwner, secondOwner],
    ] as const) {
      const created = await post(P.legal, "/api/governance/requests", {
        requestType: "ownership_transfer",
        targetUserId: to,
        propertyId,
        notes: "Compraventa inscrita",
      });
      assert.equal(created.statusCode, 201, created.body);
      assert.equal(created.json().request.property_id, propertyId);
      const asGovernor = await app.inject({
        method: "GET",
        url: `/api/governance/requests/${created.json().request.id}`,
        headers: as(P.gobernanza),
      });
      assert.equal(asGovernor.json().request.property_code, code, "Legal no ve el inventario");
      const again = await post(P.legal, "/api/governance/requests", {
        requestType: "ownership_transfer",
        targetUserId: to,
        propertyId,
      });
      assert.equal(again.statusCode, 409, "una sola transferencia abierta por activo");

      const resolved = await post(
        P.gobernanza,
        `/api/governance/requests/${created.json().request.id}/resolve`,
        { status: "approved", decisionNote: "Escritura verificada" },
      );
      assert.equal(resolved.statusCode, 200, resolved.body);
      assert.equal(resolved.json().request.previous_owner_id, from);
    }

    const seenBySecond = await app.inject({
      method: "GET",
      url: "/api/properties",
      headers: as(secondOwner),
    });
    assert.deepEqual(
      seenBySecond.json().properties.map((p: { property_code: string }) => p.property_code),
      [code],
    );
    const seenByFirst = await app.inject({
      method: "GET",
      url: "/api/properties",
      headers: as(firstOwner),
    });
    assert.equal(seenByFirst.json().properties.length, 0, "el titular anterior ya no lo ve");

    const after = await readProperty();
    assert.equal(after.owner_user_id, secondOwner);
    assert.equal(after.events - before.events, 2, "dos cambios de titular en el historial");
  });
});

describe("retirar una solicitud", () => {
  it("solo quien la creó la retira; luego queda cerrada", async () => {
    const target = await newOwner();
    const created = await post(P.control, "/api/governance/requests", {
      requestType: "role_assignment",
      targetUserId: target,
      targetRole: "contratista",
    });
    assert.equal(created.statusCode, 201, created.body);
    const url = `/api/governance/requests/${created.json().request.id}/cancel`;
    assert.equal((await post(P.gobernanza, url, {})).statusCode, 403);
    const cancelled = await post(P.control, url, { note: "Ya no hace falta" });
    assert.equal(cancelled.statusCode, 200);
    assert.equal(cancelled.json().request.status, "cancelled");
    assert.equal((await post(P.control, url, {})).statusCode, 409);
  });
});
