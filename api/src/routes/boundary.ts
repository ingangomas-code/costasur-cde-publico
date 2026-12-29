import type { BoundaryStatus, BoundaryValidation } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { withUser } from "../db.js";
import { requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";

// Punto de villa y área anexa: validación de límites del título (R4.4, migración 0071).
// Los 4 pasos del Manual §2.4 y quién da cada uno viven en las funciones app.*.

const note = (max: number) => z.string().trim().max(max).nullish();
const requestSchema = z.object({ note: note(2000) });
const limitSchema = z.object({
  kind: z.enum(["huella", "recuadro", "linderos"]),
  note: note(2000),
});
const proposalSchema = z.object({ outside: z.boolean(), description: note(4000) });
const evaluationSchema = z.object({
  decision: z.enum(["procede", "ajustes", "area_anexa"]),
  note: note(2000),
});
const annexSchema = z.object({
  decision: z.enum(["aprobada", "no_posible"]),
  areaM2: z.number().positive().max(100000).nullish(),
  note: note(2000),
});

async function status(db: pg.PoolClient, projectId: string): Promise<BoundaryStatus> {
  const s = (
    await db.query<{ s: BoundaryStatus }>("select app.boundary_status($1) as s", [projectId])
  ).rows[0]!.s;
  const fix = (v: BoundaryValidation): BoundaryValidation => ({
    ...v,
    annex_area_m2: v.annex_area_m2 === null ? null : Number(v.annex_area_m2),
  });
  return { ...s, active: s.active && fix(s.active), history: s.history.map(fix) };
}

/** Ejecuta un paso sobre la validación y devuelve el estado de su expediente. */
async function step(db: pg.PoolClient, sql: string, params: unknown[]): Promise<BoundaryStatus> {
  const row = (await db.query<{ project_id: string }>(sql, params)).rows[0]!;
  return status(db, row.project_id);
}

export async function boundaryRoutes(app: FastifyInstance) {
  // Bandeja del Directorio (Administración General, D1): áreas anexas por decidir.
  app.get("/api/limites/anexas", async (request) => {
    const userId = requireUser(request);
    return withUser(userId, async (db) => ({
      annexes: (
        await db.query(
          `select b.id, b.project_id, p.project_code, b.proposal_description, b.evaluation_note,
                  b.evaluated_at
             from public.boundary_validations b
             join public.projects p on p.id = b.project_id
            where b.status = 'evaluacion_anexa' and app.is_admin()
            order by b.evaluated_at, b.id`,
        )
      ).rows,
    }));
  });

  app.get("/api/projects/:id/limites", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, (db) => status(db, id));
  });

  // 1. Pedir la validación (quien tramita o Costasur). Mensura entra al expediente.
  app.post("/api/projects/:id/limites", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = requestSchema.parse(request.body ?? {});
    const result = await withUser(userId, (db) =>
      step(db, "select project_id from app.request_boundary_validation($1, $2)", [
        id,
        input.note ?? null,
      ]),
    );
    return reply.code(201).send(result);
  });

  // Mensura confirma el límite (huella o recuadro en un punto de villa, linderos en un solar).
  app.post("/api/limites/:id/limite", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = limitSchema.parse(request.body);
    return withUser(userId, (db) =>
      step(db, "select project_id from app.confirm_boundary_limit($1, $2, $3)", [
        id,
        input.kind,
        input.note ?? null,
      ]),
    );
  });

  // 2. Quien tramita somete la propuesta (plano con lo existente y lo propuesto).
  app.post("/api/limites/:id/propuesta", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = proposalSchema.parse(request.body);
    return withUser(userId, (db) =>
      step(db, "select project_id from app.submit_boundary_proposal($1, $2, $3)", [
        id,
        input.outside,
        input.description ?? null,
      ]),
    );
  });

  // 3. Arquitectura evalúa: procede (confirmación escrita), ajustes o área anexa.
  app.post("/api/limites/:id/evaluacion", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = evaluationSchema.parse(request.body);
    return withUser(userId, (db) =>
      step(db, "select project_id from app.evaluate_boundary_proposal($1, $2, $3)", [
        id,
        input.decision,
        input.note ?? null,
      ]),
    );
  });

  // 3b. El Directorio decide el área anexa (la venta, si la hay, ocurre fuera del CDE).
  app.post("/api/limites/:id/area-anexa", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = annexSchema.parse(request.body);
    return withUser(userId, (db) =>
      step(db, "select project_id from app.decide_annex_area($1, $2, $3, $4)", [
        id,
        input.decision,
        input.areaM2 ?? null,
        input.note ?? null,
      ]),
    );
  });

  app.post("/api/limites/:id/retirar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = requestSchema.parse(request.body ?? {});
    return withUser(userId, (db) =>
      step(db, "select project_id from app.withdraw_boundary_validation($1, $2)", [
        id,
        input.note ?? null,
      ]),
    );
  });
}
