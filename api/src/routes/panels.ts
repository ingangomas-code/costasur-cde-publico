import type { PanelSpecStatus } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { withUser } from "../db.js";
import { requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";

// Paneles solares y mantenimiento por la misma vía (R4.2/R4.3, migración 0070). Las reglas
// (criterios, quién llena, cuándo) viven en app.save_panel_spec y app.flag_scope_growth.

const bool = z.boolean().nullish();
const num = z.number().min(0).max(100000).nullish();
const specSchema = z.object({
  data: z
    .object({
      roof_type: z.enum(["inclinado", "plano"]).nullish(),
      panel_count: num,
      capacity_kwp: num,
      separation_cm: num,
      parapet_cm: num,
      same_slope: bool,
      centered: bool,
      reaches_eaves: bool,
      black_with_frame: bool,
      rails_protrude: bool,
      wiring_hidden: bool,
      hidden_by_parapet: bool,
      aligned_continuous: bool,
      equipment_hidden: bool,
    })
    .strict(),
  submit: z.boolean().default(false),
});
const alertSchema = z.object({ note: z.string().trim().min(1).max(2000) });

async function status(db: pg.PoolClient, projectId: string): Promise<PanelSpecStatus> {
  const row = (
    await db.query<{ s: PanelSpecStatus }>("select app.panel_spec_status($1) as s", [projectId])
  ).rows[0]!.s;
  return {
    ...row,
    separation_max_cm: Number(row.separation_max_cm),
    parapet_max_cm: Number(row.parapet_max_cm),
  };
}

export async function panelRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/paneles", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, (db) => status(db, id));
  });

  // Guardar o someter la ficha (someter exige todos los datos; fuera de norma solo avisa).
  app.put("/api/projects/:id/paneles", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = specSchema.parse(request.body);
    return withUser(userId, async (db) => {
      await db.query("select app.save_panel_spec($1, $2::jsonb, $3)", [
        id,
        JSON.stringify(input.data),
        input.submit,
      ]);
      return status(db, id);
    });
  });

  // Mantenimiento: Control de Obras alerta que el alcance excede el mantenimiento.
  app.post("/api/projects/:id/alerta-alcance", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { note } = alertSchema.parse(request.body);
    await withUser(userId, (db) => db.query("select app.flag_scope_growth($1, $2)", [id, note]));
    return reply.code(201).send({ ok: true });
  });
}
