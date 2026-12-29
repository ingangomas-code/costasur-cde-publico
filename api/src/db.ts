import pg from "pg";
import { config } from "./config.js";

// Las columnas `date` (OID 1082) se devuelven tal cual ("2026-10-01"): sin esto, pg las convierte
// a Date en la zona horaria local y se desplazan un dia al serializarlas.
pg.types.setTypeParser(1082, (value: string) => value);

export const pool = new pg.Pool({ connectionString: config.DATABASE_URL_APP, max: 10 });

/**
 * Ejecuta `fn` en una transaccion con la identidad del usuario fijada (SET LOCAL app.user_id).
 * Las politicas RLS y las funciones del esquema `app` leen esa identidad.
 * Con `userId = null` se ejecuta como anonimo: RLS no devolvera filas protegidas.
 */
export async function withUser<T>(
  userId: string | null,
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('app.user_id', $1, true)", [userId ?? ""]);
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Traduce los SQLSTATE de las funciones del esquema app a codigos HTTP. */
export function httpStatusForPgError(error: unknown): { status: number; message: string } | null {
  const code = (error as { code?: string } | null)?.code;
  const message = (error as { message?: string } | null)?.message ?? "Error";
  switch (code) {
    case "42501":
      return { status: 403, message };
    case "CDE04":
      return { status: 404, message };
    case "CDE01":
    case "23505": // unique_violation
    case "23514": // check_violation
      return { status: 409, message };
    case "22P02": // texto invalido para uuid/enum
      return { status: 400, message: "Parámetro inválido" };
    case "22023": // invalid_parameter_value: validacion propia de las funciones app.*
      return { status: 400, message };
    case "23503": // foreign_key_violation: referencia a algo que no existe
      return { status: 400, message: "Referencia inexistente" };
    default:
      return null;
  }
}
