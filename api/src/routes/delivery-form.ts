import type {
  DeliveryForm,
  DeliveryFormResponse,
  TakeoffResult,
  TakeoffRow,
  DeliveryFormOwner,
  DeliveryFormOwnerResponse,
} from "@cde/shared";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import { z } from "zod";
import { withUser } from "../db.js";
import { readForm0101 } from "../lib/form-0101.js";
import { HttpError } from "../lib/request.js";
import { storage } from "../storage/index.js";
import { requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";

// Formulario de Entrega digital y takeoff capa 1 (R2.2, migración 0058). Las reglas y los
// campos válidos viven en la BD; la API solo traduce los numéricos de pg a números.

interface RawTakeoff extends Omit<TakeoffRow, "value" | "limit_value"> {
  value: string | null;
  limit_value: string | null;
}

const toNumber = (value: string | number | null) => (value === null ? null : Number(value));

const takeoffRows = (rows: RawTakeoff[]): TakeoffRow[] =>
  rows.map((r) => ({
    ...r,
    result: r.result as TakeoffResult,
    value: toNumber(r.value),
    limit_value: toNumber(r.limit_value),
  }));

async function takeoff(db: PoolClient, projectId: string, data: unknown = null) {
  const result = await db.query<RawTakeoff>(
    "select * from app.delivery_form_takeoff($1, $2::jsonb)",
    [projectId, data === null ? null : JSON.stringify(data)],
  );
  return takeoffRows(result.rows);
}

const FORM_SQL = `
  select project_id, data, updated_at, submitted_at, takeoff
  from public.delivery_forms where project_id = $1`;

const ownerSchema = z.object({
  nombres: z.string().trim().min(1).max(120),
  apellidos: z.string().trim().min(1).max(120),
  telefono: z.string().trim().max(20).nullish(),
  correo: z.string().trim().max(200).nullish(),
  documento: z.string().trim().max(30).nullish(),
});

/** Tope del PDF que se lee en memoria (el 01.01 pesa menos de 1 MB). */
const MAX_FORM_BYTES = 25 * 1024 * 1024;

const formOf = (row: (DeliveryForm & { takeoff: RawTakeoff[] | null }) | undefined) =>
  row ? { ...row, takeoff: row.takeoff ? takeoffRows(row.takeoff) : null } : null;

// Solo números (o null para borrar); los nombres de campo los valida la BD.
const dataSchema = z.object({
  data: z.record(z.string().max(40), z.number().nonnegative().nullable()),
});

export async function deliveryFormRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/formulario", async (request): Promise<DeliveryFormResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, async (db) => {
      const rows = await takeoff(db, id);
      const form = (await db.query(FORM_SQL, [id])).rows[0];
      return { form: formOf(form), takeoff: rows };
    });
  });

  // Takeoff en vivo: evalúa lo que hay en pantalla sin guardarlo.
  app.post("/api/projects/:id/formulario/takeoff", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { data } = dataSchema.parse(request.body);
    return { takeoff: await withUser(userId, (db) => takeoff(db, id, data)) };
  });

  app.patch("/api/projects/:id/formulario", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { data } = dataSchema.parse(request.body);
    return withUser(userId, async (db) => {
      await db.query("select app.save_delivery_form($1, $2::jsonb)", [id, JSON.stringify(data)]);
      return { form: formOf((await db.query(FORM_SQL, [id])).rows[0]) };
    });
  });

  // Datos del propietario (§2): la RLS decide quién los ve (nunca Administración General).
  app.get(
    "/api/projects/:id/formulario/propietario",
    async (request): Promise<DeliveryFormOwnerResponse> => {
      const userId = requireUser(request);
      const { id } = idParams.parse(request.params);
      return withUser(userId, async (db) => {
        const visible = await db.query("select 1 from public.projects where id = $1", [id]);
        if (!visible.rowCount) throw new HttpError(404, "El expediente no existe");
        const owner = (
          await db.query<DeliveryFormOwner>(
            `select nombres, apellidos, telefono, correo, documento_identidad, updated_at
               from public.delivery_form_owners where project_id = $1`,
            [id],
          )
        ).rows[0];
        const complete = (
          await db.query<{ ok: boolean }>("select app.delivery_form_owner_complete($1) as ok", [id])
        ).rows[0]!.ok;
        return { owner: owner ?? null, complete };
      });
    },
  );

  app.patch("/api/projects/:id/formulario/propietario", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = ownerSchema.parse(request.body);
    await withUser(userId, (db) =>
      db.query("select app.save_delivery_form_owner($1, $2, $3, $4, $5, $6)", [
        id,
        input.nombres,
        input.apellidos,
        input.telefono ?? null,
        input.correo ?? null,
        input.documento ?? null,
      ]),
    );
    return { ok: true };
  });

  // Lee el PDF 01.01 cargado en el expediente (su versión vigente) y propone los datos.
  // No guarda: el tramitador revisa la propuesta en el asistente y la guarda.
  app.post("/api/projects/:id/formulario/importar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const file = await withUser(userId, async (db) => {
      const result = await db.query<{
        storage_path: string;
        title: string;
        version_number: number;
      }>(
        `select dv.storage_path, d.title, dv.version_number
           from public.documents d
           join public.document_versions dv on dv.id = d.current_version_id
          where d.project_id = $1 and d.category = 'formulario_entrega' and d.cde_state <> 'archive'
          order by dv.created_at desc limit 1`,
        [id],
      );
      return result.rows[0];
    });
    if (!file)
      throw new HttpError(404, "No hay un Formulario de Entrega 01.01 cargado en el expediente");
    const info = await storage.stat(file.storage_path);
    if (!info) throw new HttpError(404, "El archivo del formulario no está en el almacén");
    if (info.size > MAX_FORM_BYTES)
      throw new HttpError(400, "El PDF del formulario es demasiado grande");
    const chunks: Buffer[] = [];
    for await (const chunk of storage.stream(file.storage_path)) chunks.push(chunk as Buffer);
    let reading;
    try {
      reading = await readForm0101(new Uint8Array(Buffer.concat(chunks)));
    } catch {
      throw new HttpError(400, "El documento no es un PDF legible");
    }
    return { ...reading, document: { title: file.title, version: file.version_number } };
  });

  // Somete: 409 con la lista de lo que falta (G2); los avisos no bloquean (G1).
  app.post("/api/projects/:id/formulario/someter", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, async (db) => {
      await db.query("select app.submit_delivery_form($1)", [id]);
      return { form: formOf((await db.query(FORM_SQL, [id])).rows[0]) };
    });
  });
}
