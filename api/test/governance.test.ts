// Gobernanza: usuarios, roles, membresías y auditoría. Trabaja sobre un usuario nuevo
// (creado por solicitud) para no alterar a las personas demo. Requiere db:reset.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type { FastifyInstance } from "fastify";
import { as, DEMO_PROJECT, MISSING_ID, P, openHarnessC, type HarnessC } from "./helpers-c.js";

let h: HarnessC;
let app: FastifyInstance;
let userId: string;

async function createUserByRequest(app: FastifyInstance, role?: string) {
  const created = await app.inject({
    method: "POST",
    url: "/api/governance/requests",
    headers: as(P.legal),
    payload: {
      requestType: "new_user",
      targetEmail: `persona.${randomUUID()}@costasur.test`,
      targetDisplayName: "Persona de prueba",
      ...(role ? { targetRole: role } : {}),
    },
  });
  assert.equal(created.statusCode, 201, created.body);
  const resolved = await app.inject({
    method: "POST",
    url: `/api/governance/requests/${created.json().request.id}/resolve`,
    headers: as(P.gobernanza),
    payload: { status: "approved" },
  });
  assert.equal(resolved.statusCode, 200, resolved.body);
  return resolved.json().request.target_user_id as string;
}

before(async () => {
  h = await openHarnessC();
  app = h.app;
  userId = await createUserByRequest(app);
});
after(async () => {
  await h.close();
});

describe("GET /api/governance/users", () => {
  it("401 sin sesión y 403 para quien no gobierna", async () => {
    assert.equal(
      (await app.inject({ method: "GET", url: "/api/governance/users" })).statusCode,
      401,
    );
    for (const persona of [P.owner, P.legal, P.control]) {
      const res = await app.inject({
        method: "GET",
        url: "/api/governance/users",
        headers: as(persona),
      });
      assert.equal(res.statusCode, 403);
    }
  });

  it("Gobernanza ve perfiles con roles y membresías, sin password_hash", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/governance/users?q=arquitecto",
      headers: as(P.gobernanza),
    });
    assert.equal(res.statusCode, 200);
    const [architect] = res.json().users;
    assert.equal(architect.email, "architect.demo@costasur.com");
    assert.equal("password_hash" in architect, false);
    assert.equal("sort_key" in architect, false);
    assert.equal(architect.roles[0].role_key, "arquitecto");
    assert.ok(
      architect.memberships.some(
        (m: { project_code: string }) => m.project_code === "CDE-DEMO-001",
      ),
    );
  });

  it("pagina con cursor y valida el límite", async () => {
    const first = await app.inject({
      method: "GET",
      url: "/api/governance/users?limit=2",
      headers: as(P.admin),
    });
    const page1 = first.json();
    assert.equal(page1.users.length, 2);
    const second = await app.inject({
      method: "GET",
      url: `/api/governance/users?limit=2&cursor=${page1.nextCursor}`,
      headers: as(P.admin),
    });
    const ids = new Set([...page1.users, ...second.json().users].map((u: { id: string }) => u.id));
    assert.equal(ids.size, 4, "sin repetidos entre páginas");
    const tooMany = await app.inject({
      method: "GET",
      url: "/api/governance/users?limit=500",
      headers: as(P.admin),
    });
    assert.equal(tooMany.statusCode, 400);
  });

  it("detalle de un usuario: 200 y 404", async () => {
    const ok = await app.inject({
      method: "GET",
      url: `/api/governance/users/${userId}`,
      headers: as(P.gobernanza),
    });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().user.status, "active");
    const missing = await app.inject({
      method: "GET",
      url: `/api/governance/users/${MISSING_ID}`,
      headers: as(P.gobernanza),
    });
    assert.equal(missing.statusCode, 404);
  });
});

describe("PATCH /api/governance/users/:id (estado)", () => {
  const patch = (persona: string, id: string, payload: unknown) =>
    app.inject({
      method: "PATCH",
      url: `/api/governance/users/${id}`,
      headers: as(persona),
      payload: payload as Record<string, unknown>,
    });

  it("suspende y reactiva; nunca borra", async () => {
    const suspended = await patch(P.gobernanza, userId, { status: "suspended" });
    assert.equal(suspended.statusCode, 200);
    assert.equal(suspended.json().user.status, "suspended");
    const active = await patch(P.gobernanza, userId, { status: "active" });
    assert.equal(active.json().user.status, "active");
  });

  it("400, 403, 404", async () => {
    assert.equal((await patch(P.gobernanza, userId, { status: "deleted" })).statusCode, 400);
    assert.equal((await patch(P.legal, userId, { status: "suspended" })).statusCode, 403);
    assert.equal(
      (await patch(P.gobernanza, P.admin, { status: "suspended" })).statusCode,
      403,
      "Gobernanza no suspende a Administración",
    );
    assert.equal((await patch(P.gobernanza, MISSING_ID, { status: "active" })).statusCode, 404);
  });
});

describe("roles", () => {
  let roleId: string;

  const grant = (persona: string, id: string, payload: Record<string, unknown>) =>
    app.inject({
      method: "POST",
      url: `/api/governance/users/${id}/roles`,
      headers: as(persona),
      payload,
    });

  it("asigna un rol (201) y rechaza duplicados (409)", async () => {
    const res = await grant(P.gobernanza, userId, { roleKey: "contratista" });
    assert.equal(res.statusCode, 201, res.body);
    roleId = res.json().role.id;
    assert.equal(res.json().role.granted_by, P.gobernanza);
    assert.equal((await grant(P.gobernanza, userId, { roleKey: "contratista" })).statusCode, 409);
  });

  it("400 rol inválido, 403 escalada a admin, 404 usuario, 409 departamento inexistente", async () => {
    assert.equal((await grant(P.gobernanza, userId, { roleKey: "superusuario" })).statusCode, 400);
    assert.equal((await grant(P.gobernanza, userId, { roleKey: "admin_general" })).statusCode, 403);
    assert.equal((await grant(P.legal, userId, { roleKey: "legal" })).statusCode, 403);
    assert.equal((await grant(P.gobernanza, MISSING_ID, { roleKey: "legal" })).statusCode, 404);
    const badDepartment = await grant(P.gobernanza, userId, {
      roleKey: "legal",
      departmentId: MISSING_ID,
    });
    assert.equal(badDepartment.statusCode, 409);
  });

  it("desactiva (PATCH) y reactiva con un nuevo POST", async () => {
    const off = await app.inject({
      method: "PATCH",
      url: `/api/governance/roles/${roleId}`,
      headers: as(P.gobernanza),
      payload: { isActive: false },
    });
    assert.equal(off.statusCode, 200);
    assert.equal(off.json().role.is_active, false);
    const again = await grant(P.gobernanza, userId, { roleKey: "contratista" });
    assert.equal(again.statusCode, 201);
    assert.equal(again.json().role.id, roleId, "se reactiva el mismo registro");
    const missing = await app.inject({
      method: "PATCH",
      url: `/api/governance/roles/${MISSING_ID}`,
      headers: as(P.gobernanza),
      payload: { isActive: true },
    });
    assert.equal(missing.statusCode, 404);
  });
});

describe("membresías", () => {
  let membershipId: string;

  const add = (persona: string, payload: Record<string, unknown>) =>
    app.inject({
      method: "POST",
      url: "/api/governance/memberships",
      headers: as(persona),
      payload,
    });

  it("agrega (201), rechaza duplicados (409) y revoca (PATCH)", async () => {
    const payload = { projectId: DEMO_PROJECT, userId, membershipRole: "observador" };
    const res = await add(P.gobernanza, payload);
    assert.equal(res.statusCode, 201, res.body);
    membershipId = res.json().membership.id;
    assert.equal(res.json().membership.status, "active");
    assert.equal((await add(P.gobernanza, payload)).statusCode, 409);

    const revoked = await app.inject({
      method: "PATCH",
      url: `/api/governance/memberships/${membershipId}`,
      headers: as(P.gobernanza),
      payload: { status: "revoked" },
    });
    assert.equal(revoked.statusCode, 200);
    assert.equal(revoked.json().membership.status, "revoked");
  });

  it("400, 403 y 404", async () => {
    assert.equal(
      (await add(P.gobernanza, { projectId: DEMO_PROJECT, userId, membershipRole: "jefe" }))
        .statusCode,
      400,
    );
    assert.equal(
      (await add(P.control, { projectId: DEMO_PROJECT, userId, membershipRole: "observador" }))
        .statusCode,
      403,
    );
    assert.equal(
      (await add(P.gobernanza, { projectId: MISSING_ID, userId, membershipRole: "observador" }))
        .statusCode,
      404,
    );
    const missing = await app.inject({
      method: "PATCH",
      url: `/api/governance/memberships/${MISSING_ID}`,
      headers: as(P.gobernanza),
      payload: { status: "revoked" },
    });
    assert.equal(missing.statusCode, 404);
  });
});

describe("GET /api/audit", () => {
  it("los cambios de roles y membresías quedan auditados por trigger", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/audit?entityType=project_members&limit=100",
      headers: as(P.gobernanza),
    });
    assert.equal(res.statusCode, 200);
    const event = res
      .json()
      .events.find(
        (e: { metadata: { new?: { user_id?: string } } }) => e.metadata.new?.user_id === userId,
      );
    assert.ok(event, "alta o revocación de la membresía auditada");
    assert.equal(event.actor_name, "Gobernanza Demo");
  });

  it("filtra por entidad, pagina, y es solo para quien gobierna", async () => {
    const first = await app.inject({
      method: "GET",
      url: "/api/audit?limit=1",
      headers: as(P.admin),
    });
    assert.equal(first.json().events.length, 1);
    const second = await app.inject({
      method: "GET",
      url: `/api/audit?limit=1&cursor=${first.json().nextCursor}`,
      headers: as(P.admin),
    });
    assert.notEqual(second.json().events[0].id, first.json().events[0].id);
    assert.equal(
      (await app.inject({ method: "GET", url: "/api/audit", headers: as(P.owner) })).statusCode,
      403,
    );
    assert.equal(
      (
        await app.inject({
          method: "GET",
          url: "/api/audit?entityType=x;drop",
          headers: as(P.admin),
        })
      ).statusCode,
      400,
    );
    assert.equal((await app.inject({ method: "GET", url: "/api/audit" })).statusCode, 401);
  });
});
