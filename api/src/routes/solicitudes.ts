import {
  PROJECT_REQUEST_TYPES,
  type ProjectSolicitudes,
  type SolicitudInboxItem,
} from "@cde/shared";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { withUser } from "../db.js";
import { requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";

// «+ Solicitudes» del expediente abierto (migración 0084): propuestas de cambio y solicitudes
// del expediente. Las reglas (quién, en qué fase, quién decide) viven en las funciones app.*.

const proposalSchema = z.object({ description: z.string().trim().min(1).max(2000) });
const proposalDecision = z.object({
  accept: z.boolean(),
  note: z.string().trim().max(1000).nullish(),
});
const time = z.string().regex(/^\d{2}:\d{2}$/);
const requestSchema = z.object({
  type: z.enum(PROJECT_REQUEST_TYPES),
  department: z.enum(["control_obras", "arquitectura"]).nullish(),
  subject: z.string().trim().min(1).max(160),
  details: z.string().trim().min(1).max(2000),
  dateFrom: z.iso.date().nullish(),
  dateTo: z.iso.date().nullish(),
  timeFrom: time.nullish(),
  timeTo: time.nullish(),
});
const requestDecision = z.object({
  approve: z.boolean(),
  note: z.string().trim().max(1000).nullish(),
  scheduledAt: z.iso.datetime({ offset: true }).nullish(),
});

async function solicitudes(db: pg.PoolClient, projectId: string): Promise<ProjectSolicitudes> {
  return (
    await db.query<{ s: ProjectSolicitudes }>("select app.project_solicitudes($1) as s", [
      projectId,
    ])
  ).rows[0]!.s;
}

async function onProject(db: pg.PoolClient, sql: string, params: unknown[]) {
  const projectId = (await db.query<{ project_id: string }>(sql, params)).rows[0]!.project_id;
  return solicitudes(db, projectId);
}

export async function solicitudesRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/solicitudes", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, (db) => solicitudes(db, id));
  });

  // Lo pendiente que decide el departamento de quien pregunta (Arquitectura o Control de Obras).
  app.get("/api/solicitudes/bandeja", async (request) => {
    const userId = requireUser(request);
    const items = await withUser(
      userId,
      async (db) =>
        (await db.query<{ items: SolicitudInboxItem[] }>("select app.solicitudes_inbox() as items"))
          .rows[0]!.items,
    );
    return { items };
  });

  // Propuesta de cambio del propietario o del contratista: llega directo a Arquitectura.
  app.post("/api/projects/:id/propuestas", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { description } = proposalSchema.parse(request.body);
    const result = await withUser(userId, (db) =>
      onProject(db, "select project_id from app.propose_change($1, $2)", [id, description]),
    );
    return reply.code(201).send(result);
  });

  app.post("/api/propuestas/:id/decision", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = proposalDecision.parse(request.body);
    return withUser(userId, (db) =>
      onProject(db, "select project_id from app.decide_change_proposal($1, $2, $3)", [
        id,
        input.accept,
        input.note ?? null,
      ]),
    );
  });

  app.post("/api/propuestas/:id/retirar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, (db) =>
      onProject(db, "select project_id from app.withdraw_change_proposal($1)", [id]),
    );
  });

  // Solicitud del expediente: fuera de horario, equipo pesado, reunión u otra.
  app.post("/api/projects/:id/solicitudes", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = requestSchema.parse(request.body);
    const result = await withUser(userId, (db) =>
      onProject(
        db,
        "select project_id from app.create_project_request($1, $2, $3, $4, $5, $6, $7, $8, $9)",
        [
          id,
          input.type,
          input.department ?? null,
          input.subject,
          input.details,
          input.dateFrom ?? null,
          input.dateTo ?? null,
          input.timeFrom ?? null,
          input.timeTo ?? null,
        ],
      ),
    );
    return reply.code(201).send(result);
  });

  app.post("/api/solicitudes/:id/decision", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = requestDecision.parse(request.body);
    return withUser(userId, (db) =>
      onProject(db, "select project_id from app.decide_project_request($1, $2, $3, $4)", [
        id,
        input.approve,
        input.note ?? null,
        input.scheduledAt ?? null,
      ]),
    );
  });

  app.post("/api/solicitudes/:id/cancelar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, (db) =>
      onProject(db, "select project_id from app.cancel_project_request($1)", [id]),
    );
  });
}
