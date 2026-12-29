import type {
  AiStatus,
  AiTakeoffReview,
  AiTakeoffReviewState,
  AssistantReply,
  OwnerDraft,
} from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { aiEnabled, aiSimulated, assertAiBudget, modelFor } from "../ai/claude.js";
import { askAssistant, profileOf } from "../ai/assistant.js";
import { publicProfile } from "../ai/assistant-profiles.js";
import { runTakeoffReview } from "../ai/takeoff-review.js";
import { withUser } from "../db.js";
import { requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";

// Asistentes de IA (R5, migración 0074, ADR 0013). Sin ANTHROPIC_API_KEY en el servidor la IA
// está apagada: el estado lo dice y las acciones responden 503. La IA explica y prepara; no
// decide ni somete.

const turnsSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().trim().min(1).max(4000),
      }),
    )
    .min(1)
    .max(20),
});

const DRAFTS_SQL = `
  select d.id, d.property_id, p.property_code, d.project_type, d.title, d.notes, d.created_at
  from public.ai_owner_drafts d
  left join public.properties p on p.id = d.property_id
  where d.owner_id = app.current_user_id() and d.status = 'borrador'
  order by d.created_at desc, d.id desc
  limit 20`;

export async function aiRoutes(app: FastifyInstance) {
  app.get("/api/ia/estado", async (request): Promise<AiStatus> => {
    const userId = requireUser(request);
    const profile = await profileOf(userId);
    return {
      profile: profile ? publicProfile(profile) : null,
      enabled: aiEnabled(),
      model: aiSimulated() ? "simulado" : modelFor("asistente"),
      simulated: aiSimulated(),
    };
  });

  // R5.1: la última revisión asistida del takeoff (solo Arquitectura y Gobernanza la leen).
  app.get(
    "/api/projects/:id/ia/revision-takeoff",
    async (request): Promise<AiTakeoffReviewState> => {
      const userId = requireUser(request);
      const { id } = idParams.parse(request.params);
      return withUser(userId, async (db) => {
        const canRequest = (
          await db.query<{ ok: boolean }>("select app.can_request_ai_review($1) as ok", [id])
        ).rows[0]!.ok;
        const latest =
          (
            await db.query<AiTakeoffReview>(
              `select id, created_at, model, summary, items from public.ai_takeoff_reviews
              where project_id = $1 order by created_at desc, id desc limit 1`,
              [id],
            )
          ).rows[0] ?? null;
        return { enabled: aiEnabled(), simulated: aiSimulated(), can_request: canRequest, latest };
      });
    },
  );

  app.post("/api/projects/:id/ia/revision-takeoff", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    await assertAiBudget(userId);
    const review = await runTakeoffReview(userId, id);
    return reply.code(201).send(review);
  });

  // Asistente por rol (propietario, arquitecto, contratista y personal de Costasur). El perfil
  // lo decide el servidor; el historial (solo texto) lo guarda la web.
  app.post("/api/asistente/mensajes", async (request): Promise<AssistantReply> => {
    const userId = requireUser(request);
    const { messages } = turnsSchema.parse(request.body);
    await assertAiBudget(userId);
    return askAssistant(userId, messages);
  });

  app.get("/api/asistente/borradores", async (request): Promise<{ drafts: OwnerDraft[] }> => {
    const userId = requireUser(request);
    return {
      drafts: await withUser(userId, async (db) => (await db.query<OwnerDraft>(DRAFTS_SQL)).rows),
    };
  });

  app.post("/api/asistente/borradores/:id/descartar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    await withUser(userId, (db) => db.query("select app.discard_owner_draft($1)", [id]));
    return { ok: true };
  });
}
