import {
  AUTHORIZATION_SCOPES,
  type AuthorizationCandidate,
  type ProjectAuthorization,
  type ProjectAuthorizationResponse,
} from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withUser } from "../db.js";
import { HttpError, requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";

// Autorización del propietario con evidencia tipificada (R2.1, migración 0056). Las reglas
// viven en las funciones app.confirm_owner_authorization y app.register_authorization_evidence;
// la lectura pasa por RLS (participantes del expediente).

const AUTH_SQL = `
  select a.id, a.evidence_type, a.professional_id, pf.display_name as professional_name,
         a.professional_license, a.scope, to_char(a.authorized_on, 'YYYY-MM-DD') as authorized_on,
         a.submitter_ids, a.document_id, d.title as document_title, a.sender_email,
         a.sender_matches, a.status, a.confirmed_at, a.created_at
  from public.project_authorizations a
  left join public.profiles pf on pf.id = a.professional_id
  left join public.documents d on d.id = a.document_id
  where a.project_id = $1
  order by a.created_at desc, a.id desc`;

const CANDIDATES_SQL = `
  select pm.user_id, coalesce(pf.display_name, 'Profesional') as display_name, pm.membership_role
  from public.project_members pm
  left join public.profiles pf on pf.id = pm.user_id
  where pm.project_id = $1 and pm.membership_role in ('arquitecto', 'contratista')
    and pm.status in ('pending', 'active')
  order by pm.membership_role, pf.display_name`;

const base = z.object({
  professionalId: z.uuid(),
  license: z.string().trim().max(40).nullish(),
  scope: z.enum(AUTHORIZATION_SCOPES),
  submitterIds: z.array(z.uuid()).max(2, "Máximo dos tramitadores").optional(),
});

const evidenceSchema = base.extend({
  documentId: z.uuid(),
  evidenceType: z.enum(["correo", "carta"]),
  senderEmail: z.string().trim().max(200).nullish(),
  authorizedOn: z.iso.date(),
});

export async function authorizationRoutes(app: FastifyInstance) {
  app.get(
    "/api/projects/:id/autorizacion",
    async (request): Promise<ProjectAuthorizationResponse> => {
      const userId = requireUser(request);
      const { id } = idParams.parse(request.params);
      return withUser(userId, async (db) => {
        const project = (
          await db.query<{ procedure_track: ProjectAuthorizationResponse["track"]; phase: string }>(
            "select procedure_track, phase from public.projects where id = $1",
            [id],
          )
        ).rows[0];
        if (!project) throw new HttpError(404, "El expediente no existe");
        const history = (await db.query<ProjectAuthorization>(AUTH_SQL, [id])).rows;
        const candidates = (await db.query<AuthorizationCandidate>(CANDIDATES_SQL, [id])).rows;
        return {
          track: project.procedure_track,
          phase: project.phase,
          current: history.find((a) => a.status === "vigente") ?? null,
          pending: history.find((a) => a.status === "pendiente") ?? null,
          history,
          candidates,
        };
      });
    },
  );

  // El propietario confirma dentro del CDE: abre la fase siguiente (sin Revisión Técnica).
  app.post("/api/projects/:id/autorizacion/confirmar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = base.parse(request.body);
    const project = await withUser(userId, async (db) => {
      const result = await db.query<{ id: string; phase: string }>(
        "select id, phase from app.confirm_owner_authorization($1, $2, $3, $4, $5::uuid[])",
        [id, input.professionalId, input.license ?? null, input.scope, input.submitterIds ?? null],
      );
      return result.rows[0]!;
    });
    return { project };
  });

  // Quien cargó la carta o el correo tipifica su evidencia; Revisión Técnica la valida.
  app.post("/api/projects/:id/autorizacion/evidencia", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = evidenceSchema.parse(request.body);
    const authorization = await withUser(userId, async (db) => {
      const result = await db.query<{ id: string; sender_matches: boolean | null }>(
        `select id, sender_matches from app.register_authorization_evidence(
           $1, $2, $3, $4, $5, $6, $7, $8::date, $9::uuid[])`,
        [
          id,
          input.documentId,
          input.evidenceType,
          input.senderEmail ?? null,
          input.professionalId,
          input.license ?? null,
          input.scope,
          input.authorizedOn,
          input.submitterIds ?? null,
        ],
      );
      return result.rows[0]!;
    });
    return reply.code(201).send({ authorization });
  });
}
