import type {
  Project,
  ProjectMembership,
  ProjectMembershipResponse,
  ProjectResponse,
  Review,
  ReviewsResponse,
  WorkflowEvent,
  WorkflowEventsResponse,
} from "@cde/shared";
import { CONTROL_STATUSES, REVIEW_DECISIONS, WORKFLOW_STAGES } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withUser } from "../db.js";
import { projectDates } from "../lib/sql.js";
import { assertInternalAccess, assertProjectVisible } from "../lib/access.js";
import { decodeCursor, keysetParams, pageQuerySchema, toPage } from "../lib/pagination.js";
import { requireUser } from "../lib/request.js";
import { idParams, optionalText } from "../lib/validation.js";

// Workflow del expediente: eventos, revisiones por etapa, autorizacion del contratista
// y estado operativo. Las mutaciones delegan en las funciones app.* (gates reales).

// RLS (workflow_events_read) ya limita al propietario a los eventos marcados para el.
const EVENTS_SQL = `
  select e.*, e.created_at::text as cursor_key, a.display_name as actor_name
  from public.workflow_events e
  left join public.profiles a on a.id = e.actor_id
  where e.project_id = $1
    and ($2::text is null or (e.created_at, e.id) < ($2::text::timestamptz, $3::uuid))
  order by e.created_at desc, e.id desc
  limit $4
`;

const REVIEWS_SQL = `
  select r.*,
         r.created_at::text as cursor_key,
         pf.display_name as reviewer_name,
         dep.slug as department_slug,
         dep.name as department_name,
         doc.id as document_id,
         doc.title as document_title,
         doc.category as document_category,
         dv.version_number
  from public.reviews r
  left join public.profiles pf on pf.id = r.reviewer_id
  left join public.departments dep on dep.id = r.department_id
  left join public.document_versions dv on dv.id = r.document_version_id
  left join public.documents doc on doc.id = dv.document_id
  where r.project_id = $1
    and ($2::text is null or r.workflow_stage = $2)
    and ($3::text is null or (r.created_at, r.id) < ($3::text::timestamptz, $4::uuid))
  order by r.created_at desc, r.id desc
  limit $5
`;

const reviewsQuery = pageQuerySchema.extend({ stage: z.enum(WORKFLOW_STAGES).optional() });

const reviewSchema = z.object({
  documentVersionId: z.uuid(),
  stage: z.enum(WORKFLOW_STAGES),
  decision: z.enum(REVIEW_DECISIONS),
  comment: optionalText(4000),
});

const contractorSchema = z.object({ contractorEmail: z.email().max(254) });

const statusSchema = z.object({
  status: z.enum(CONTROL_STATUSES),
  comment: optionalText(2000),
});

export async function workflowRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/events", async (request): Promise<WorkflowEventsResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { limit, cursor } = pageQuerySchema.parse(request.query);
    const rows = await withUser(userId, async (db) => {
      await assertProjectVisible(db, id);
      const result = await db.query<WorkflowEvent & { cursor_key: string }>(EVENTS_SQL, [
        id,
        ...keysetParams(decodeCursor(cursor), limit),
      ]);
      return result.rows;
    });
    const page = toPage(rows, limit);
    return { events: page.items, nextCursor: page.nextCursor };
  });

  app.get("/api/projects/:id/reviews", async (request): Promise<ReviewsResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { limit, cursor, stage } = reviewsQuery.parse(request.query);
    const rows = await withUser(userId, async (db) => {
      await assertInternalAccess(db, id);
      const result = await db.query<Review & { cursor_key: string }>(REVIEWS_SQL, [
        id,
        stage ?? null,
        ...keysetParams(decodeCursor(cursor), limit),
      ]);
      return result.rows;
    });
    const page = toPage(rows, limit);
    return { reviews: page.items, nextCursor: page.nextCursor };
  });

  app.post("/api/projects/:id/reviews", async (request, reply): Promise<ProjectResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = reviewSchema.parse(request.body);
    const project = await withUser(userId, async (db) => {
      await assertProjectVisible(db, id);
      const result = await db.query<Project>(
        `select p.*, ${projectDates("p")} from app.submit_workflow_review($1, $2, $3, $4, $5) p`,
        [id, input.documentVersionId, input.stage, input.decision, input.comment ?? null],
      );
      return result.rows[0] as Project;
    });
    reply.code(201);
    return { project };
  });

  app.post("/api/projects/:id/contractor", async (request): Promise<ProjectMembershipResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { contractorEmail } = contractorSchema.parse(request.body);
    const member = await withUser(userId, async (db) => {
      await assertProjectVisible(db, id);
      const result = await db.query<ProjectMembership>(
        "select * from app.authorize_contractor($1, $2)",
        [id, contractorEmail],
      );
      return result.rows[0] as ProjectMembership;
    });
    return { member };
  });

  app.post("/api/projects/:id/status", async (request): Promise<ProjectResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = statusSchema.parse(request.body);
    const project = await withUser(userId, async (db) => {
      await assertProjectVisible(db, id);
      const result = await db.query<Project>(
        `select p.*, ${projectDates("p")} from app.set_project_status($1, $2, $3) p`,
        [id, input.status, input.comment ?? null],
      );
      return result.rows[0] as Project;
    });
    return { project };
  });
}
