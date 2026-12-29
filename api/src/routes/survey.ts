import type { SurveyAgendaItem, SurveyStatus } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { withUser } from "../db.js";
import { requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";

// Mensura: puntos de control obligatorios (R3.2, migración 0065). Las reglas (antelación,
// quién solicita, programa, registra, escala y autoriza) viven en las funciones app.*.

const day = z.iso.date();
const note = z.string().trim().max(1000).nullish();

const requestSchema = z.object({
  checkpoint: z.string().regex(/^[a-z_]{2,40}$/),
  requestedFor: day,
  details: z.string().trim().min(1).max(2000),
});
const scheduleSchema = z.object({ scheduledOn: day });
const rescheduleSchema = z.object({ scheduledOn: day, note: z.string().trim().max(500).nullish() });
const resultSchema = z.object({
  result: z.enum(["conforme", "con_observaciones", "no_conforme"]),
  findings: z.string().trim().max(2000).nullish(),
});
const noteSchema = z.object({ note });

async function status(db: pg.PoolClient, projectId: string): Promise<SurveyStatus> {
  return (await db.query<{ s: SurveyStatus }>("select app.survey_status($1) as s", [projectId]))
    .rows[0]!.s;
}

/** Ejecuta una acción sobre una solicitud y devuelve el estado de su expediente. */
async function act(db: pg.PoolClient, sql: string, params: unknown[]): Promise<SurveyStatus> {
  const projectId = (await db.query<{ project_id: string }>(sql, params)).rows[0]!.project_id;
  return status(db, projectId);
}

export async function surveyRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/mensura", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, (db) => status(db, id));
  });

  app.post("/api/projects/:id/mensura", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = requestSchema.parse(request.body);
    const result = await withUser(userId, (db) =>
      act(db, "select project_id from app.request_survey($1, $2, $3, $4)", [
        id,
        input.checkpoint,
        input.requestedFor,
        input.details,
      ]),
    );
    return reply.code(201).send(result);
  });

  app.post("/api/mensura/:id/programar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = scheduleSchema.parse(request.body);
    return withUser(userId, (db) =>
      act(db, "select project_id from app.schedule_survey($1, $2)", [id, input.scheduledOn]),
    );
  });

  // Mensura cambia la fecha de una inspección ya programada (0072).
  app.post("/api/mensura/:id/reprogramar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = rescheduleSchema.parse(request.body);
    return withUser(userId, (db) =>
      act(db, "select project_id from app.reschedule_survey($1, $2, $3)", [
        id,
        input.scheduledOn,
        input.note ?? null,
      ]),
    );
  });

  app.post("/api/mensura/:id/resultado", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = resultSchema.parse(request.body);
    return withUser(userId, (db) =>
      act(db, "select project_id from app.record_survey_result($1, $2, $3)", [
        id,
        input.result,
        input.findings ?? null,
      ]),
    );
  });

  app.post("/api/mensura/:id/escalar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = noteSchema.parse(request.body ?? {});
    return withUser(userId, (db) =>
      act(db, "select project_id from app.escalate_survey($1, $2)", [id, input.note ?? null]),
    );
  });

  app.post("/api/mensura/:id/autorizar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = noteSchema.parse(request.body ?? {});
    return withUser(userId, (db) =>
      act(db, "select project_id from app.authorize_survey_proceed($1, $2)", [
        id,
        input.note ?? null,
      ]),
    );
  });

  // Agenda de Mensura (U6): solicitudes abiertas con el plazo de 10 días hábiles.
  app.get("/api/mensura/agenda", async (request): Promise<{ items: SurveyAgendaItem[] }> => {
    const userId = requireUser(request);
    return withUser(userId, async (db) => ({
      items: (
        await db.query<SurveyAgendaItem>(
          `select request_id, project_id, project_code, checkpoint_key, checkpoint_name, state,
                  requested_at, requested_for, response_due, business_days_left, scheduled_on,
                  short_notice
             from app.survey_agenda()`,
        )
      ).rows,
    }));
  });
}
