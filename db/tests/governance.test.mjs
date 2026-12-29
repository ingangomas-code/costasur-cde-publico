// Solicitudes de gobernanza (migración 0031) con RLS activo: alta de usuario, rol y
// transferencia de titularidad. Todo ocurre en una transacción que se revierte al final.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import dotenv from "dotenv";
import pg from "pg";

dotenv.config({ path: new URL("../../.env", import.meta.url), quiet: true });

const URL_APP =
  process.env.DATABASE_URL_APP ?? "postgres://cde_app:cde_app_local@localhost:55432/costasur_cde";

const P = {
  admin: "a0000000-0000-4000-8000-000000000001",
  gobernanza: "a0000000-0000-4000-8000-000000000002",
  owner: "a0000000-0000-4000-8000-000000000003",
  architect: "a0000000-0000-4000-8000-000000000004",
  contractor: "a0000000-0000-4000-8000-000000000005",
  control: "a0000000-0000-4000-8000-000000000007",
  legal: "a0000000-0000-4000-8000-000000000008",
};
const PROJECT = "b0000000-0000-4000-8000-000000000001";

let db;

async function as(userId, sql, params = []) {
  await db.query("select set_config('app.user_id', $1, true)", [userId]);
  return db.query(sql, params);
}

async function expectError(userId, sql, params, sqlstate) {
  await db.query("savepoint attempt");
  try {
    await as(userId, sql, params);
    assert.fail(`se esperaba el error ${sqlstate}`);
  } catch (error) {
    if (error.name === "AssertionError") throw error;
    assert.equal(error.code, sqlstate, error.message);
  } finally {
    await db.query("rollback to savepoint attempt");
  }
}

const NEW_USER =
  "select * from app.create_governance_request('new_user', null, $1, $2, $3, null, null, null, 'Alta para la obra')";
const ROLE =
  "select * from app.create_governance_request('role_assignment', $1, null, null, $2, null, null, null, null)";
const TRANSFER =
  "select * from app.create_governance_request('ownership_transfer', $1, null, null, null, null, $2, null, 'Compraventa inscrita')";
const RESOLVE = "select * from app.resolve_governance_request($1, $2, $3)";

describe("solicitudes de gobernanza (0031)", () => {
  let buyerId;
  let villaId;

  before(async () => {
    db = new pg.Client({ connectionString: URL_APP });
    await db.connect();
    await db.query("begin");
    villaId = (
      await as(P.admin, "select id from public.properties where property_code = 'DEMO-VILLA-001'")
    ).rows[0].id;
  });
  after(async () => {
    await db.query("rollback");
    await db.end();
  });

  it("solo el personal autorizado crea solicitudes", async () => {
    await expectError(
      P.owner,
      NEW_USER,
      ["comprador@costasur.test", "Comprador", "propietario"],
      "42501",
    );
    await expectError(P.contractor, ROLE, [P.owner, "arquitecto"], "42501");
    await expectError(P.architect, TRANSFER, [P.owner, villaId], "42501");
    await expectError(
      P.legal,
      NEW_USER,
      ["owner.demo@costasur.com", "Duplicado", "propietario"],
      "CDE01",
    );
    await expectError(P.legal, NEW_USER, ["no-es-correo", "X", null], "CDE01");
    await expectError(P.legal, ROLE, [P.owner, "propietario"], "CDE01"); // ya lo tiene
  });

  it("alta de usuario: Legal la pide, Gobernanza la aprueba (nunca quien la pidió)", async () => {
    const created = await as(P.legal, NEW_USER, [
      "Comprador@Costasur.test",
      "Comprador Villa 1",
      "propietario",
    ]);
    const requestId = created.rows[0].id;
    assert.equal(created.rows[0].target_email, "comprador@costasur.test");
    await expectError(P.legal, NEW_USER, ["comprador@costasur.test", "Otra vez", null], "CDE01");

    const notified = await as(
      P.gobernanza,
      "select count(*)::int n from public.notifications where notification_type = 'governance_request'",
    );
    assert.ok(notified.rows[0].n >= 1, "Gobernanza recibe aviso");

    await expectError(P.legal, RESOLVE, [requestId, "approved", null], "42501");
    await expectError(P.gobernanza, RESOLVE, [requestId, "rejected", null], "CDE01"); // sin motivo
    const resolved = await as(P.gobernanza, RESOLVE, [requestId, "approved", "Documentación OK"]);
    buyerId = resolved.rows[0].target_user_id;
    assert.ok(buyerId);
    assert.equal(resolved.rows[0].status, "approved");
    await expectError(P.gobernanza, RESOLVE, [requestId, "approved", null], "CDE01"); // ya cerrada

    const roles = await as(
      P.gobernanza,
      "select role_key, is_active from public.user_roles where user_id = $1",
      [buyerId],
    );
    assert.deepEqual(roles.rows, [{ role_key: "propietario", is_active: true }]);
    const profile = await as(
      P.gobernanza,
      "select status, is_demo from public.profiles where id = $1",
      [buyerId],
    );
    assert.deepEqual(profile.rows[0], { status: "active", is_demo: false });
  });

  it("nadie aprueba su propia solicitud", async () => {
    const own = await as(P.gobernanza, ROLE, [buyerId, "arquitecto"]);
    await expectError(P.gobernanza, RESOLVE, [own.rows[0].id, "approved", null], "CDE01");
    const review = await as(P.gobernanza, RESOLVE, [own.rows[0].id, "in_review", null]);
    assert.equal(review.rows[0].status, "in_review", "sí puede pasarla a revisión");
    const approved = await as(P.admin, RESOLVE, [own.rows[0].id, "approved", null]);
    assert.equal(approved.rows[0].status, "approved");
  });

  it("los roles de administración solo los concede el Administrador General", async () => {
    const req = await as(P.legal, ROLE, [buyerId, "gobernanza"]);
    await expectError(P.gobernanza, RESOLVE, [req.rows[0].id, "approved", null], "42501");
    const ok = await as(P.admin, RESOLVE, [req.rows[0].id, "approved", null]);
    assert.equal(ok.rows[0].status, "approved");
  });

  it("transferencia de titularidad: actualiza el activo, su historial y los expedientes abiertos", async () => {
    await expectError(P.legal, TRANSFER, [P.architect, villaId], "CDE01"); // no es propietario
    await expectError(P.legal, TRANSFER, [P.owner, villaId], "CDE01"); // ya es el titular
    const req = await as(P.legal, TRANSFER, [buyerId, villaId]);
    const requestId = req.rows[0].id;
    await expectError(P.legal, TRANSFER, [buyerId, villaId], "CDE01"); // ya hay una abierta

    const before = await as(P.owner, "select count(*)::int n from public.projects where id = $1", [
      PROJECT,
    ]);
    assert.equal(before.rows[0].n, 1);

    const resolved = await as(P.gobernanza, RESOLVE, [requestId, "approved", "Escritura 123/2026"]);
    assert.equal(resolved.rows[0].previous_owner_id, P.owner);

    const property = await as(
      P.gobernanza,
      "select owner_user_id from public.properties where id = $1",
      [villaId],
    );
    assert.equal(property.rows[0].owner_user_id, buyerId);

    const history = await as(
      P.gobernanza,
      "select event_type, changes from public.property_events where property_id = $1 order by created_at, event_type",
      [villaId],
    );
    const types = history.rows.map((r) => r.event_type);
    assert.ok(types.includes("ownership_change"), "el trigger del activo registra el cambio");
    assert.ok(types.includes("ownership_transfer_approved"));
    const change = history.rows.find((r) => r.event_type === "ownership_change");
    assert.deepEqual(change.changes.owner_user_id, { old: P.owner, new: buyerId });

    const members = await as(
      P.admin,
      "select user_id, status from public.project_members where project_id = $1 and membership_role = 'propietario' order by user_id",
      [PROJECT],
    );
    assert.deepEqual(
      members.rows,
      [
        { user_id: P.owner, status: "revoked" },
        { user_id: buyerId, status: "active" },
      ].sort((a, b) => a.user_id.localeCompare(b.user_id)),
    );

    const after = await as(P.owner, "select count(*)::int n from public.projects where id = $1", [
      PROJECT,
    ]);
    assert.equal(after.rows[0].n, 0, "el titular anterior deja de ver el expediente");
    const buyerSees = await as(
      buyerId,
      "select count(*)::int n from public.projects where id = $1",
      [PROJECT],
    );
    assert.equal(buyerSees.rows[0].n, 1, "el nuevo titular entra al expediente");
  });

  it("quien la pidió la retira; los demás no; RLS limita la lectura", async () => {
    const req = await as(P.control, ROLE, [buyerId, "contratista"]);
    const id = req.rows[0].id;
    await expectError(
      P.architect,
      "select * from app.cancel_governance_request($1)",
      [id],
      "CDE04",
    );
    await expectError(
      P.gobernanza,
      "select * from app.cancel_governance_request($1)",
      [id],
      "42501",
    );
    const cancelled = await as(P.control, "select * from app.cancel_governance_request($1)", [id]);
    assert.equal(cancelled.rows[0].status, "cancelled");

    // RLS: nadie ve solicitudes ajenas (tampoco las que otras pruebas dejaron confirmadas).
    const FOREIGN =
      "select count(*)::int n from public.governance_requests where requested_by <> $1 and target_user_id is distinct from $1";
    for (const persona of [P.architect, P.control, P.legal]) {
      const foreign = await as(persona, FOREIGN, [persona]);
      assert.equal(foreign.rows[0].n, 0, `${persona} solo ve las suyas`);
    }
    const controlSees = await as(
      P.control,
      "select count(*)::int n from public.governance_requests where id = $1",
      [id],
    );
    assert.equal(controlSees.rows[0].n, 1, "Control ve la suya");
    const buyerSees = await as(buyerId, "select count(*)::int n from public.governance_requests");
    assert.ok(buyerSees.rows[0].n >= 3, "el usuario afectado ve las solicitudes que le afectan");

    await expectError(
      P.gobernanza,
      "update public.governance_requests set status = 'approved'",
      [],
      "42501",
    );
    const audit = await as(
      P.gobernanza,
      "select count(*)::int n from public.audit_events where entity_type = 'governance_requests' and entity_id = $1",
      [id],
    );
    assert.equal(audit.rows[0].n, 2, "alta y cancelación auditadas");
  });
});
