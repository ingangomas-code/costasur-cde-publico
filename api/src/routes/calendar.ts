import { CALENDAR_ACTIVITY_TYPES } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { HttpError, requireUser } from "../lib/request.js";
import { assertVisible, idParam, item, items, run } from "./docs-gov-helpers.js";

type Json = Record<string, unknown> & { id: string };

const datetime = z.iso.datetime({ offset: true });
const optionalId = z.uuid().nullable().optional();
const MAX_RANGE_MS = 93 * 24 * 3600 * 1000;

const rangeQuery = z
  .object({
    from: datetime,
    to: datetime,
    projectId: z.uuid().optional(),
    departmentId: z.uuid().optional(),
    supervisorId: z.uuid().optional(),
  })
  .refine((q) => Date.parse(q.to) > Date.parse(q.from), {
    message: "«to» debe ser posterior a «from»",
  })
  .refine((q) => Date.parse(q.to) - Date.parse(q.from) <= MAX_RANGE_MS, {
    message: "El rango máximo es de 93 días",
  });

const createBody = z.object({
  projectId: optionalId,
  departmentId: optionalId,
  supervisorId: optionalId,
  activityType: z.enum(CALENDAR_ACTIVITY_TYPES),
  title: z.string().trim().min(3).max(160),
  startsAt: datetime,
  endsAt: datetime,
  description: z.string().trim().max(4000).nullable().optional(),
  allDay: z.boolean().optional(),
  location: z.string().trim().max(300).nullable().optional(),
  visibility: z.enum(["department_internal", "project_members", "participants"]).optional(),
  contractorRequestId: optionalId,
  inspectionId: optionalId,
});
const rescheduleBody = z.object({ startsAt: datetime, endsAt: datetime });
const statusBody = z.object({
  status: z.enum(["scheduled", "in_progress", "completed", "cancelled"]),
});
const participantBody = z.object({
  userId: z.uuid(),
  participantRole: z.enum(["attendee", "observer"]).default("attendee"),
});
const responseBody = z.object({ response: z.enum(["accepted", "declined", "tentative"]) });
const slotsQuery = z.object({
  durationMinutes: z.coerce.number().int().min(15).max(600),
  startDate: z.iso.date(),
  projectId: z.uuid().optional(),
  supervisorId: z.uuid().optional(),
  departmentId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(20).default(5),
  dayStart: z.iso.time().default("08:00"),
  dayEnd: z.iso.time().default("17:00"),
  days: z.coerce.number().int().min(1).max(60).default(14),
});
const supervisorsQuery = z.object({ departmentId: z.uuid().optional() });
const assignBody = z.object({
  supervisorId: z.uuid(),
  notes: z.string().trim().max(2000).optional(),
});
const enforcementBody = z.object({
  actionType: z.enum(["amonestacion", "sancion"]),
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(1).max(4000),
  recipientId: z.uuid(),
  activityId: optionalId,
  incidentId: optionalId,
  dueAt: datetime.nullable().optional(),
});
const enforcementStatusBody = z.object({
  status: z.enum(["issued", "responded", "resolved", "cancelled"]),
  note: z.string().trim().max(4000).optional(),
});

const ACTIVITY_JSON = `
  to_jsonb(ca) || jsonb_build_object(
    'project_code', pr.project_code, 'project_title', pr.title,
    'department_name', d.name,
    'organizer_name', o.display_name, 'supervisor_name', s.display_name
  )`;
const ACTIVITY_JOINS = `
  left join public.projects pr on pr.id = ca.project_id
  left join public.departments d on d.id = ca.department_id
  left join public.profiles o on o.id = ca.organizer_id
  left join public.profiles s on s.id = ca.supervisor_id`;

function loadActivity(db: pg.PoolClient, id: string) {
  return item<Json>(
    db,
    `select ${ACTIVITY_JSON} as item from public.calendar_activities ca ${ACTIVITY_JOINS} where ca.id = $1`,
    [id],
  );
}

function loadParticipants(db: pg.PoolClient, activityId: string) {
  return items<Json>(
    db,
    `select to_jsonb(cap) || jsonb_build_object('display_name', p.display_name) as item
     from public.calendar_activity_participants cap
     left join public.profiles p on p.id = cap.user_id
     where cap.activity_id = $1
     order by cap.created_at, cap.id`,
    [activityId],
  );
}

const ENFORCEMENT_JSON = `
  to_jsonb(e) || jsonb_build_object('recipient_name', rp.display_name)`;

function loadEnforcement(db: pg.PoolClient, id: string) {
  return item<Json>(
    db,
    `select ${ENFORCEMENT_JSON} as item from public.project_enforcement_actions e
     left join public.profiles rp on rp.id = e.recipient_id where e.id = $1`,
    [id],
  );
}

const assertProjectVisible = (db: pg.PoolClient, projectId: string) =>
  assertVisible(
    db,
    "select 1 from public.projects where id = $1",
    [projectId],
    "El expediente no existe",
  );

export async function calendarRoutes(app: FastifyInstance) {
  // Actividades visibles que se cruzan con [from, to).
  app.get("/api/calendar/activities", async (request) => {
    const userId = requireUser(request);
    const query = rangeQuery.parse(request.query);
    const activities = await run(userId, (db) =>
      items<Json>(
        db,
        `select ${ACTIVITY_JSON} as item
         from public.calendar_activities ca ${ACTIVITY_JOINS}
         where ca.starts_at < $2 and ca.ends_at > $1
           and ($3::uuid is null or ca.project_id = $3)
           and ($4::uuid is null or ca.department_id = $4)
           and ($5::uuid is null or ca.supervisor_id = $5)
         order by ca.starts_at, ca.id
         limit 500`,
        [
          query.from,
          query.to,
          query.projectId ?? null,
          query.departmentId ?? null,
          query.supervisorId ?? null,
        ],
      ),
    );
    return { activities };
  });

  app.get("/api/calendar/activities/:id", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    return run(userId, async (db) => {
      const activity = await loadActivity(db, id);
      if (!activity) throw new HttpError(404, "La actividad no existe");
      return { activity, participants: await loadParticipants(db, id) };
    });
  });

  app.post("/api/calendar/activities", async (request, reply) => {
    const userId = requireUser(request);
    const body = createBody.parse(request.body);
    const activity = await run(userId, async (db) => {
      const { rows } = await db.query<{ id: string }>(
        `select id from app.create_calendar_activity($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          body.projectId ?? null,
          body.departmentId ?? null,
          body.supervisorId ?? null,
          body.activityType,
          body.title,
          body.startsAt,
          body.endsAt,
          body.description ?? null,
          body.allDay ?? false,
          body.location ?? null,
          body.visibility ?? null,
          body.contractorRequestId ?? null,
          body.inspectionId ?? null,
        ],
      );
      return loadActivity(db, rows[0]!.id);
    });
    reply.code(201);
    return { activity };
  });

  app.post("/api/calendar/activities/:id/reschedule", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const body = rescheduleBody.parse(request.body);
    return run(userId, async (db) => {
      await db.query("select 1 from app.reschedule_calendar_activity($1, $2, $3)", [
        id,
        body.startsAt,
        body.endsAt,
      ]);
      return { activity: await loadActivity(db, id) };
    });
  });

  app.post("/api/calendar/activities/:id/status", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const { status } = statusBody.parse(request.body);
    return run(userId, async (db) => {
      await db.query("select 1 from app.set_calendar_activity_status($1, $2)", [id, status]);
      return { activity: await loadActivity(db, id) };
    });
  });

  app.post("/api/calendar/activities/:id/participants", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const body = participantBody.parse(request.body);
    const participants = await run(userId, async (db) => {
      await db.query("select 1 from app.add_calendar_participant($1, $2, $3)", [
        id,
        body.userId,
        body.participantRole,
      ]);
      return loadParticipants(db, id);
    });
    reply.code(201);
    return { participants };
  });

  app.post("/api/calendar/activities/:id/response", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const { response } = responseBody.parse(request.body);
    return run(userId, async (db) => {
      const participant = await item<Json>(
        db,
        "select to_jsonb(p) as item from app.respond_calendar_activity($1, $2) p",
        [id, response],
      );
      return { participant };
    });
  });

  // Huecos libres (días laborables, hora de Santo Domingo).
  app.get("/api/calendar/slots", async (request) => {
    const userId = requireUser(request);
    const q = slotsQuery.parse(request.query);
    const slots = await run(userId, async (db) => {
      const { rows } = await db.query<{ starts_at: Date; ends_at: Date }>(
        `select starts_at, ends_at
         from app.find_calendar_slots($1, $2::date, $3, $4, $5, $6, $7::time, $8::time, $9)`,
        [
          q.durationMinutes,
          q.startDate,
          q.projectId ?? null,
          q.supervisorId ?? null,
          q.departmentId ?? null,
          q.limit,
          q.dayStart,
          q.dayEnd,
          q.days,
        ],
      );
      return rows.map((row) => ({
        starts_at: row.starts_at.toISOString(),
        ends_at: row.ends_at.toISOString(),
      }));
    });
    return { slots };
  });

  app.get("/api/calendar/supervisors", async (request) => {
    const userId = requireUser(request);
    const { departmentId } = supervisorsQuery.parse(request.query);
    const supervisors = await run(userId, async (db) => {
      const { rows } = await db.query<{ list: Json[] }>(
        "select app.list_calendar_supervisors($1) as list",
        [departmentId ?? null],
      );
      return rows[0]?.list ?? [];
    });
    return { supervisors };
  });

  // Supervisor principal del expediente (historial: la activa primero).
  app.get("/api/projects/:id/supervisor", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    return run(userId, async (db) => {
      await assertProjectVisible(db, id);
      const assignments = await items<Json>(
        db,
        `select to_jsonb(a) || jsonb_build_object('supervisor_name', s.display_name) as item
         from public.project_supervisor_assignments a
         left join public.profiles s on s.id = a.supervisor_id
         where a.project_id = $1
         order by (a.status = 'active') desc, a.assigned_at desc, a.id`,
        [id],
      );
      return { assignments };
    });
  });

  app.post("/api/projects/:id/supervisor", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const body = assignBody.parse(request.body);
    const assignment = await run(userId, (db) =>
      item<Json>(
        db,
        "select to_jsonb(a) as item from app.assign_project_supervisor($1, $2, $3) a",
        [id, body.supervisorId, body.notes ?? null],
      ),
    );
    reply.code(201);
    return { assignment };
  });

  // Amonestaciones del expediente (RLS: Control, Gobernanza o el destinatario una vez emitida).
  app.get("/api/projects/:id/enforcement-actions", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    return run(userId, async (db) => {
      await assertProjectVisible(db, id);
      const actions = await items<Json>(
        db,
        `select ${ENFORCEMENT_JSON} as item
         from public.project_enforcement_actions e
         left join public.profiles rp on rp.id = e.recipient_id
         where e.project_id = $1
         order by e.created_at desc, e.id desc
         limit 200`,
        [id],
      );
      return { actions };
    });
  });

  app.post("/api/projects/:id/enforcement-actions", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const body = enforcementBody.parse(request.body);
    const action = await run(userId, async (db) => {
      const { rows } = await db.query<{ id: string }>(
        "select id from app.create_enforcement_action($1, $2, $3, $4, $5, $6, $7, $8)",
        [
          id,
          body.actionType,
          body.title,
          body.description,
          body.recipientId,
          body.activityId ?? null,
          body.incidentId ?? null,
          body.dueAt ?? null,
        ],
      );
      return loadEnforcement(db, rows[0]!.id);
    });
    reply.code(201);
    return { action };
  });

  app.post("/api/enforcement-actions/:id/status", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const body = enforcementStatusBody.parse(request.body);
    return run(userId, async (db) => {
      await db.query("select 1 from app.set_enforcement_status($1, $2, $3)", [
        id,
        body.status,
        body.note ?? null,
      ]);
      return { action: await loadEnforcement(db, id) };
    });
  });
}
