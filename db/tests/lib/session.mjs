// Utilidades para pruebas de BD: conexión como cde_app (RLS activo) y como propietario
// de la base (sin RLS, para calcular lo esperado), cambio de persona y errores esperados.
import assert from "node:assert/strict";
import dotenv from "dotenv";
import pg from "pg";

dotenv.config({ path: new URL("../../../.env", import.meta.url), quiet: true });

export const URL_APP =
  process.env.DATABASE_URL_APP ?? "postgres://cde_app:cde_app_local@localhost:55432/costasur_cde";
export const URL_OWNER =
  process.env.DATABASE_URL_OWNER ??
  "postgres://cde_owner:cde_owner_local@localhost:55432/costasur_cde";

export async function connect(url) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  return client;
}

/** Fija la persona de la transacción en curso (equivale a withUser de la API). */
export async function setPersona(db, userId) {
  await db.query("select set_config('app.user_id', $1, true)", [userId ?? ""]);
}

/** Ejecuta como una persona. */
export async function as(db, userId, sql, params = []) {
  await setPersona(db, userId);
  return db.query(sql, params);
}

/**
 * Ejecuta `fn` dentro de un savepoint que siempre se revierte: deja la transacción como
 * estaba y libera los bloqueos de fila (las pruebas de BD corren en paralelo).
 */
let savepoints = 0;
export async function inSavepoint(db, fn) {
  // Nombre único: los savepoints pueden anidarse (un escenario que hace varios intentos).
  const name = `probe_${++savepoints}`;
  await db.query(`savepoint ${name}`);
  try {
    return await fn();
  } finally {
    await db.query(`rollback to savepoint ${name}`);
    await db.query(`release savepoint ${name}`);
  }
}

/** Intenta algo y devuelve `{ ok, rowCount, rows, code, message }` sin abortar la transacción. */
export async function attempt(db, userId, sql, params = []) {
  return inSavepoint(db, async () => {
    try {
      const result = await as(db, userId, sql, params);
      return { ok: true, rowCount: result.rowCount, rows: result.rows };
    } catch (error) {
      return { ok: false, code: error.code, message: error.message };
    }
  });
}

/** Afirma que la sentencia falla con un SQLSTATE concreto. */
export async function expectError(db, userId, sql, params, sqlstate) {
  const result = await attempt(db, userId, sql, params);
  assert.equal(
    result.ok,
    false,
    `se esperaba el error ${sqlstate} y la sentencia funcionó (${result.rowCount} filas)`,
  );
  assert.equal(result.code, sqlstate, result.message);
  return result;
}

/** Afirma que la sentencia funciona y devuelve su resultado. */
export async function expectOk(db, userId, sql, params) {
  const result = await attempt(db, userId, sql, params);
  assert.equal(result.ok, true, `no debía fallar: ${result.code} ${result.message}`);
  return result;
}
