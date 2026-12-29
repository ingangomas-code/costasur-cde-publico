// Guardia de roles de administración (migración 0032) con RLS activo.
// Todo ocurre en una transacción que se revierte al final.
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
};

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

const GRANT = "insert into public.user_roles (user_id, role_key, granted_by) values ($1, $2, $3)";

describe("guardia de roles de administración (0032)", () => {
  before(async () => {
    db = new pg.Client({ connectionString: URL_APP });
    await db.connect();
    await db.query("begin");
  });
  after(async () => {
    await db.query("rollback");
    await db.end();
  });

  it("Gobernanza asigna roles operativos pero no puede ascenderse", async () => {
    await as(P.gobernanza, GRANT, [P.architect, "contratista", P.gobernanza]);
    await expectError(P.gobernanza, GRANT, [P.gobernanza, "admin_general", P.gobernanza], "42501");
    await expectError(P.gobernanza, GRANT, [P.architect, "gobernanza", P.gobernanza], "42501");
    // Con 0010 Gobernanza ni siquiera ve la fila del rol de administración: la actualización
    // no afecta a ninguna fila (no hay error, pero tampoco efecto).
    const hidden = await as(
      P.gobernanza,
      "update public.user_roles set is_active = false where user_id = $1 and role_key = 'admin_general'",
      [P.admin],
    );
    assert.equal(hidden.rowCount, 0);
    const still = await as(
      P.admin,
      "select is_active from public.user_roles where user_id = $1 and role_key = 'admin_general'",
      [P.admin],
    );
    assert.equal(still.rows[0].is_active, true);
  });

  it("un rol concedido no cambia de clave ni de usuario", async () => {
    await expectError(
      P.gobernanza,
      "update public.user_roles set role_key = 'control_obras' where user_id = $1 and role_key = 'arquitecto'",
      [P.architect],
      "CDE01",
    );
  });

  it("el Administrador General concede gobernanza, pero no se quita el último admin", async () => {
    await as(P.admin, GRANT, [P.architect, "gobernanza", P.admin]);
    await expectError(
      P.admin,
      "update public.user_roles set is_active = false where user_id = $1 and role_key = 'admin_general'",
      [P.admin],
      "CDE01",
    );
    await expectError(
      P.admin,
      "update public.profiles set status = 'suspended' where id = $1",
      [P.admin],
      "CDE01",
    );
  });

  it("Gobernanza no suspende a Administración; sí a perfiles operativos", async () => {
    await expectError(
      P.gobernanza,
      "update public.profiles set status = 'suspended' where id = $1",
      [P.admin],
      "42501",
    );
    const { rowCount } = await as(
      P.gobernanza,
      "update public.profiles set status = 'suspended' where id = $1",
      [P.owner],
    );
    assert.equal(rowCount, 1);
  });
});
