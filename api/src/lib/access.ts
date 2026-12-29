import type { PoolClient } from "pg";
import { HttpError } from "./request.js";

/**
 * Comprobaciones previas de acceso a un expediente. No sustituyen a RLS ni a las
 * funciones app.*: solo distinguen 404 (no existe o no es visible) de 403 (visible,
 * pero la informacion es interna) usando las mismas funciones de la BD.
 */

const NOT_VISIBLE = "El expediente no existe o no es visible";

/** 404 si el expediente no existe o RLS no lo deja ver. */
export async function assertProjectVisible(db: PoolClient, projectId: string): Promise<void> {
  const { rowCount } = await db.query("select 1 from public.projects where id = $1", [projectId]);
  if (!rowCount) throw new HttpError(404, NOT_VISIBLE);
}

/**
 * 404 si no es visible; 403 si es visible pero el usuario no ve informacion interna
 * (revisiones, bitacora, incidencias, inspecciones, solicitudes): p. ej. el propietario.
 */
export async function assertInternalAccess(db: PoolClient, projectId: string): Promise<void> {
  const { rows } = await db.query<{ visible: boolean; internal: boolean }>(
    `select exists (select 1 from public.projects where id = $1) as visible,
            app.can_see_internal($1) as internal`,
    [projectId],
  );
  const access = rows[0];
  if (!access?.visible) throw new HttpError(404, NOT_VISIBLE);
  if (!access.internal) {
    throw new HttpError(403, "Información interna del expediente: tu rol no tiene acceso");
  }
}
