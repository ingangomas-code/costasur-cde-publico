import type {
  ExecutiveAreas,
  ExecutiveAreasResponse,
  ProjectPermit,
  ProjectPermitsResponse,
} from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withUser } from "../db.js";
import { HttpError, requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";

// Fase 2: proyecto ejecutivo y técnico (R2.4, migración 0062). Las reglas viven en
// app.declare_executive_areas y app.set_project_permit; la API traduce numéricos de pg.

type Raw<T> = { [K in keyof T]: T[K] extends number | null ? string | number | null : T[K] };
const num = (value: string | number | null) => (value === null ? null : Number(value));

function areasOf(row: Raw<ExecutiveAreas> | undefined): ExecutiveAreas | null {
  if (!row) return null;
  return {
    ...row,
    huella_m2: Number(row.huella_m2),
    construccion_total_m2: Number(row.construccion_total_m2),
    baseline_huella_m2: num(row.baseline_huella_m2),
    baseline_construccion_total_m2: num(row.baseline_construccion_total_m2),
    variation_pct: num(row.variation_pct),
    threshold_pct: Number(row.threshold_pct),
  };
}

const AREAS_SQL = `
  select huella_m2, construccion_total_m2, baseline_huella_m2, baseline_construccion_total_m2,
         variation_pct, threshold_pct, accepted, declared_at
  from public.project_executive_areas where project_id = $1`;

const areasSchema = z.object({
  huella_m2: z.number().positive(),
  construccion_total_m2: z.number().positive(),
});

const permitParams = z.object({ id: z.uuid(), key: z.string().regex(/^[a-z_]{2,40}$/) });
const permitSchema = z.object({
  status: z.enum(["presentado", "no_aplica"]),
  documentId: z.uuid().nullish(),
  note: z.string().trim().max(500).nullish(),
});

export async function phase2Routes(app: FastifyInstance) {
  app.get(
    "/api/projects/:id/areas-ejecutivas",
    async (request): Promise<ExecutiveAreasResponse> => {
      const userId = requireUser(request);
      const { id } = idParams.parse(request.params);
      return withUser(userId, async (db) => {
        const visible = await db.query("select 1 from public.projects where id = $1", [id]);
        if (!visible.rowCount) throw new HttpError(404, "El expediente no existe");
        const declared = areasOf((await db.query(AREAS_SQL, [id])).rows[0]);
        const base = (
          await db.query<{ h: string | null; c: string | null }>(
            `select data ->> 'huella_m2' as h, data ->> 'construccion_total_m2' as c
               from public.delivery_forms where project_id = $1 and submitted_at is not null`,
            [id],
          )
        ).rows[0];
        const threshold = (
          await db.query<{ t: string | null }>(
            "select value ->> 'umbral_coherencia_programa_pct' as t from kb.settings where key = 'fase2'",
          )
        ).rows[0]?.t;
        return {
          declared,
          baseline:
            base?.h && base?.c
              ? { huella_m2: Number(base.h), construccion_total_m2: Number(base.c) }
              : null,
          thresholdPct: threshold ? Number(threshold) : 10,
        };
      });
    },
  );

  // Declara el programa de áreas: dentro del umbral, queda aceptado (y puede cerrar la etapa);
  // fuera, el expediente vuelve a anteproyecto. La respuesta trae la fase resultante.
  app.post("/api/projects/:id/areas-ejecutivas", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = areasSchema.parse(request.body);
    return withUser(userId, async (db) => {
      const row = (
        await db.query(
          `select huella_m2, construccion_total_m2, baseline_huella_m2, baseline_construccion_total_m2,
                  variation_pct, threshold_pct, accepted, declared_at
             from app.declare_executive_areas($1, $2, $3)`,
          [id, input.huella_m2, input.construccion_total_m2],
        )
      ).rows[0];
      const phase = (
        await db.query<{ phase: string }>("select phase from public.projects where id = $1", [id])
      ).rows[0]!.phase;
      return { declared: areasOf(row), phase };
    });
  });

  app.get("/api/projects/:id/permisos", async (request): Promise<ProjectPermitsResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, async (db) => {
      const visible = await db.query("select 1 from public.projects where id = $1", [id]);
      if (!visible.rowCount) throw new HttpError(404, "El expediente no existe");
      const permits = (
        await db.query<ProjectPermit>(
          `select permit_key, name, institution, note, status, document_id, document_title,
                  comment, updated_at from app.project_permits($1)`,
          [id],
        )
      ).rows;
      return { permits };
    });
  });

  app.patch("/api/projects/:id/permisos/:key", async (request) => {
    const userId = requireUser(request);
    const { id, key } = permitParams.parse(request.params);
    const input = permitSchema.parse(request.body);
    await withUser(userId, (db) =>
      db.query("select app.set_project_permit($1, $2, $3, $4, $5)", [
        id,
        key,
        input.status,
        input.documentId ?? null,
        input.note ?? null,
      ]),
    );
    return { ok: true };
  });
}
