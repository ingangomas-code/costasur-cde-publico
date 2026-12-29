import type { LicenseValidityStatus, PendingExtension, StatusProposal } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { withUser } from "../db.js";
import { requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";

// Vigencia, prórroga y propuestas de estatus (R3.3, migración 0066). Las reglas viven en
// app.request_license_extension, app.decide_license_extension y app.decide_status_proposal.

const extensionSchema = z.object({
  until: z.iso.date(),
  reason: z.string().trim().min(1).max(2000),
  scheduleDocumentId: z.uuid(),
});
const decisionSchema = z.object({
  approve: z.boolean(),
  note: z.string().trim().max(1000).nullish(),
});
const proposalDecisionSchema = z.object({
  accept: z.boolean(),
  note: z.string().trim().max(1000).nullish(),
});
const listQuery = z.object({ todas: z.enum(["0", "1"]).optional() });

async function status(db: pg.PoolClient, projectId: string): Promise<LicenseValidityStatus> {
  return (
    await db.query<{ s: LicenseValidityStatus }>("select app.license_status($1) as s", [projectId])
  ).rows[0]!.s;
}

export async function licenseValidityRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/vigencia", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, (db) => status(db, id));
  });

  // Prórroga: contratista o propietario, antes del vencimiento, con cronograma nuevo.
  app.post("/api/projects/:id/vigencia/prorroga", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = extensionSchema.parse(request.body);
    const result = await withUser(userId, async (db) => {
      await db.query("select app.request_license_extension($1, $2, $3, $4)", [
        id,
        input.until,
        input.reason,
        input.scheduleDocumentId,
      ]);
      return status(db, id);
    });
    return reply.code(201).send(result);
  });

  // Bandeja del Directorio: prórrogas pendientes de los expedientes visibles.
  app.get("/api/prorrogas", async (request): Promise<{ extensions: PendingExtension[] }> => {
    const userId = requireUser(request);
    return withUser(userId, async (db) => ({
      extensions: (
        await db.query<PendingExtension>(
          `select e.id, e.project_id, pr.project_code, l.license_number, e.previous_until,
                  e.requested_until, e.reason, e.requested_at,
                  -- Quién la pidió por su papel (sin datos personales del propietario, ADR 0012).
                  (select pm.membership_role from public.project_members pm
                    where pm.project_id = e.project_id and pm.user_id = e.requested_by
                      and pm.membership_role in ('contratista', 'arquitecto', 'propietario')
                    order by pm.membership_role limit 1) as requested_by_role,
                  e.schedule_document_id, d.title as schedule_title
             from public.license_extensions e
             left join public.documents d on d.id = e.schedule_document_id
             join public.projects pr on pr.id = e.project_id
             join public.licenses l on l.id = e.license_id
            where e.status = 'pendiente'
            order by e.requested_at, e.id`,
        )
      ).rows,
    }));
  });

  app.post("/api/prorrogas/:id/decision", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = decisionSchema.parse(request.body);
    return withUser(userId, async (db) => {
      const projectId = (
        await db.query<{ project_id: string }>(
          "select project_id from app.decide_license_extension($1, $2, $3)",
          [id, input.approve, input.note ?? null],
        )
      ).rows[0]!.project_id;
      return status(db, projectId);
    });
  });

  // Propuestas solar → villa (I8): el CDE propone; Control de Obras decide.
  app.get("/api/estatus/propuestas", async (request): Promise<{ proposals: StatusProposal[] }> => {
    const userId = requireUser(request);
    const { todas } = listQuery.parse(request.query);
    return withUser(userId, async (db) => ({
      proposals: (
        await db.query<StatusProposal>(
          `select id, property_id, property_code, sector, project_id, project_code, trigger_kind,
                  detail, detected_at, status, decided_at, decision_note
             from app.status_proposal_list($1)`,
          [todas === "1"],
        )
      ).rows,
    }));
  });

  app.post("/api/estatus/propuestas/:id/decision", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = proposalDecisionSchema.parse(request.body);
    return withUser(userId, async (db) => {
      const row = (
        await db.query<StatusProposal>(
          "select id, status, decided_at, decision_note from app.decide_status_proposal($1, $2, $3)",
          [id, input.accept, input.note ?? null],
        )
      ).rows[0]!;
      return { proposal: row };
    });
  });
}
