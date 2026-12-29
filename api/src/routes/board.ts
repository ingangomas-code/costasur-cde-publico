import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import {
  COMMITTEE_RECOMMENDATION_LABELS,
  type BoardAgendaResponse,
  type BoardReview,
  type BoardStatusResponse,
  type CommitteeRecommendation,
} from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withUser } from "../db.js";
import { buildLetterPdf, sha256 } from "../lib/letter-pdf.js";
import { HttpError, requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";
import { storage } from "../storage/index.js";

// Comité de Diseño → Directorio de Planificación (R2.3, migración 0060). Las reglas viven en
// app.record_committee_recommendation y app.record_board_decision; aquí se genera la Carta de
// aprobación del Directorio (PDF) cuando se aprueba.

const REVIEWS_SQL = `
  select r.id, r.stage, r.session_at, r.decision, r.comment, r.decided_at,
         pf.display_name as decided_by_name, r.letter_document_id
  from public.project_board_reviews r
  left join public.profiles pf on pf.id = r.decided_by
  where r.project_id = $1
  order by r.created_at desc, r.decided_at desc nulls first`;

const recommendationSchema = z.object({
  recommendation: z.enum(["favorable", "condicionada", "desfavorable"]),
  comment: z.string().trim().max(2000).nullish(),
});

const decisionSchema = z.object({
  decision: z.enum(["aprobado", "devuelto"]),
  comment: z.string().trim().max(2000).nullish(),
});

const santoDomingoDate = (value: Date) =>
  new Intl.DateTimeFormat("es-DO", { dateStyle: "long", timeZone: "America/Santo_Domingo" }).format(
    value,
  );

export async function boardRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/comite", async (request): Promise<BoardStatusResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, async (db) => {
      const project = (
        await db.query<{ phase: string }>("select phase from public.projects where id = $1", [id])
      ).rows[0];
      if (!project) throw new HttpError(404, "El expediente no existe");
      const reviews = (await db.query<BoardReview>(REVIEWS_SQL, [id])).rows;
      const waiting = (
        await db.query<{ d: number | null }>("select app.board_waiting_days($1) as d", [id])
      ).rows[0]!.d;
      const inBoard = project.phase === "revision_tecnica" || project.phase === "directorio";
      return {
        phase: project.phase,
        reviews,
        open: reviews.find((r) => r.decided_at === null) ?? null,
        waitingDays: inBoard ? waiting : null,
      };
    });
  });

  // Agenda de las sesiones: expedientes en el Comité o en el Directorio que ve quien pregunta.
  app.get("/api/comite/agenda", async (request): Promise<BoardAgendaResponse> => {
    const userId = requireUser(request);
    const items = await withUser(userId, async (db) => {
      const result = await db.query(
        `select pr.id as project_id, pr.project_code, pr.title, pr.phase, r.session_at,
                coalesce(app.board_waiting_days(pr.id), 0) as waiting_days,
                (select c.decision from public.project_board_reviews c
                  where c.project_id = pr.id and c.stage = 'comite' and c.decided_at is not null
                  order by c.decided_at desc limit 1) as recommendation
           from public.projects pr
           join public.project_board_reviews r on r.project_id = pr.id and r.decided_at is null
            and r.stage = case pr.phase when 'revision_tecnica' then 'comite' else 'directorio' end
          where pr.phase in ('revision_tecnica', 'directorio')
          order by r.session_at, pr.project_code`,
      );
      return result.rows;
    });
    return { items } as BoardAgendaResponse;
  });

  app.post("/api/projects/:id/comite/recomendacion", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = recommendationSchema.parse(request.body);
    const project = await withUser(userId, async (db) => {
      const result = await db.query<{ id: string; phase: string }>(
        "select id, phase from app.record_committee_recommendation($1, $2, $3)",
        [id, input.recommendation, input.comment ?? null],
      );
      return result.rows[0]!;
    });
    return { project };
  });

  // Decisión del Directorio. Aprobar genera la Carta de aprobación (PDF) y la publica en el
  // expediente; devolver solo registra el motivo.
  app.post("/api/projects/:id/directorio/decision", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = decisionSchema.parse(request.body);
    if (input.decision === "devuelto") {
      const project = await withUser(userId, async (db) => {
        const result = await db.query<{ id: string; phase: string }>(
          "select id, phase from app.record_board_decision($1, 'devuelto', $2, null)",
          [id, input.comment ?? null],
        );
        return result.rows[0]!;
      });
      return { project };
    }

    const temp = await storage.tempPath();
    let key: string | null = null;
    try {
      const project = await withUser(userId, async (db) => {
        const info = (
          await db.query<{
            project_code: string;
            title: string;
            property_code: string;
            sector: string | null;
            phase: string;
            recommendation: CommitteeRecommendation | null;
            conditions: string | null;
          }>(
            `select pr.project_code, pr.title, p.property_code, p.sector, pr.phase,
                    c.decision as recommendation, c.comment as conditions
               from public.projects pr
               join public.properties p on p.id = pr.property_id
               left join lateral (
                 select r.decision, r.comment from public.project_board_reviews r
                  where r.project_id = pr.id and r.stage = 'comite' and r.decided_at is not null
                  order by r.decided_at desc limit 1) c on true
              where pr.id = $1`,
            [id],
          )
        ).rows[0];
        if (!info) throw new HttpError(404, "El expediente no existe");
        if (info.phase !== "directorio") {
          throw new HttpError(409, "El expediente no está en el Directorio");
        }

        const pdf = buildLetterPdf({
          title: "Carta de aprobación del anteproyecto",
          subtitle: "Directorio de Planificación",
          facts: [
            ["Expediente", info.project_code],
            ["Proyecto", info.title],
            ["Activo", `${info.property_code}${info.sector ? ` - ${info.sector}` : ""}`],
            ["Fecha", santoDomingoDate(new Date())],
            [
              "Comité de Diseño",
              info.recommendation ? COMMITTEE_RECOMMENDATION_LABELS[info.recommendation] : "-",
            ],
          ],
          body: [
            "El Directorio de Planificación de Costasur aprueba el anteproyecto del expediente indicado.",
            "Se habilita la etapa de planos técnicos.",
            info.conditions ? `Condiciones del Comité de Diseño: ${info.conditions}` : "",
            input.comment ? `Observaciones del Directorio: ${input.comment}` : "",
          ]
            .filter(Boolean)
            .join("\n"),
          footer:
            "Documento generado por el CDE de Costasur. Simulación: no tiene validez hasta que Costasur autorice el sello oficial.",
        });
        await writeFile(temp, pdf);

        const documentId = randomUUID();
        const versionId = randomUUID();
        key = `${id}/${documentId}/${versionId}_carta_aprobacion_directorio.pdf`;
        await db.query(
          `select app.register_document($1, $2, $3, 'carta_directorio', 'Carta de aprobación del Directorio',
             'Aprobación del anteproyecto por el Directorio de Planificación.', true,
             'carta_aprobacion_directorio.pdf', 'application/pdf', $4, $5, $6, false)`,
          [documentId, versionId, id, pdf.length, sha256(pdf), key],
        );
        const result = await db.query<{ id: string; phase: string }>(
          "select id, phase from app.record_board_decision($1, 'aprobado', $2, $3)",
          [id, input.comment ?? null, documentId],
        );
        // El archivo entra al almacén al final: si la BD rechazó algo, no queda huérfano.
        await storage.put(key, temp);
        return result.rows[0]!;
      });
      return { project };
    } catch (error) {
      await storage.discardTemp(temp);
      if (key) await storage.remove(key).catch(() => undefined);
      throw error;
    }
  });
}
