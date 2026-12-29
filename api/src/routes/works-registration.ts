import { REGISTRATION_CHECKS, WORK_TYPES, type WorksRegistrationStatus } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { withUser } from "../db.js";
import { requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";

// Registro de Obra 01.05 con doble aceptación (R3.1, migración 0064). Las reglas (quién llena,
// quién acepta, qué falta y cuándo se emite la licencia) viven en las funciones app.*.

const day = z.iso.date();
const text = (max: number) => z.string().trim().max(max).nullish();

const saveSchema = z.object({
  workType: z.enum(WORK_TYPES),
  estimatedEndDate: day.nullish(),
  contractorTaxId: text(40),
  contractorRepresentative: text(160),
  platformCode: text(80),
  scopeDescription: text(4000),
});

const checkSchema = z.object({
  check: z.enum(REGISTRATION_CHECKS),
  on: day.nullish(),
  note: text(500),
});

async function status(db: pg.PoolClient, projectId: string): Promise<WorksRegistrationStatus> {
  const row = (
    await db.query<{ s: WorksRegistrationStatus }>(
      "select app.works_registration_status($1) as s",
      [projectId],
    )
  ).rows[0]!;
  return { ...row.s, fee_reference_rd: Number(row.s.fee_reference_rd) };
}

export async function worksRegistrationRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/registro-obra", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, (db) => status(db, id));
  });

  // Guarda los datos (contratista o propietario). Si cambian, las aceptaciones se anulan.
  app.patch("/api/projects/:id/registro-obra", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = saveSchema.parse(request.body);
    return withUser(userId, async (db) => {
      await db.query("select app.save_works_registration($1, $2, $3, $4, $5, $6, $7)", [
        id,
        input.workType,
        input.estimatedEndDate ?? null,
        input.contractorTaxId ?? null,
        input.contractorRepresentative ?? null,
        input.platformCode ?? null,
        input.scopeDescription ?? null,
      ]);
      return status(db, id);
    });
  });

  app.post("/api/projects/:id/registro-obra/aceptar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, async (db) => {
      await db.query("select app.accept_works_registration($1)", [id]);
      return status(db, id);
    });
  });

  // Control de Obras: no objeción interna, reunión en sitio e inducción.
  app.post("/api/projects/:id/registro-obra/comprobaciones", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = checkSchema.parse(request.body);
    return withUser(userId, async (db) => {
      await db.query("select app.record_registration_check($1, $2, $3, $4)", [
        id,
        input.check,
        input.on ?? null,
        input.note ?? null,
      ]);
      return status(db, id);
    });
  });

  // Emite la licencia de inicio de obra y abre la obra. 409 con lo que falte.
  app.post("/api/projects/:id/registro-obra/licencia", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, async (db) => {
      const license = (
        await db.query<{ id: string; license_number: string; expires_at: string }>(
          "select id, license_number, expires_at from app.issue_works_license($1)",
          [id],
        )
      ).rows[0]!;
      const phase = (
        await db.query<{ phase: string }>("select phase from public.projects where id = $1", [id])
      ).rows[0]!.phase;
      return { license, phase };
    });
  });
}
