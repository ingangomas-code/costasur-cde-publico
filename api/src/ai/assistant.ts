/*
 * Motor del asistente por rol (R5 ampliado, ADR 0013). Una vuelta del chat: elige el perfil por
 * los roles reales del usuario, ofrece al modelo SOLO las herramientas de ese perfil, las ejecuta
 * con su identidad (RLS), quita contactos de lo que devuelven y entrega texto llano.
 * Nunca somete ni decide: no existe ninguna herramienta que lo haga.
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { AssistantTurn, OwnerDraft } from "@cde/shared";
import { withUser } from "../db.js";
import { HttpError } from "../lib/request.js";
import {
  EXTERNAL_RULES,
  INTERNAL_RULES,
  PROFILE_ROLES,
  profileForRoles,
  type Profile,
} from "./assistant-profiles.js";
import { TOOLS } from "./assistant-tools.js";
import { callClaude, redactContacts, textOf } from "./claude.js";

type Param = Anthropic.Beta.Messages.BetaMessageParam;
type ToolResult = Anthropic.Beta.Messages.BetaToolResultBlockParam;

const MAX_STEPS = 6;

const COMMON = `Trabajas en el CDE de Costasur Casa de Campo (República Dominicana). Hablas en español y
tratas a la persona siempre de usted, nunca de tú.
Escribe texto llano, sin Markdown: nada de asteriscos, almohadillas ni cursivas; para enumerar usa
guiones al inicio de línea. Cuando expliques una norma, cita documento, sección y página. No des
asesoría legal ni financiera ni prometas aprobaciones: decide Costasur. Si no sabes algo, dilo.`;

/** Instrucciones de sistema del perfil (estables: se guardan en caché). */
export function systemFor(profile: Profile): string {
  return [
    `Eres el asistente de ${profile.label}.`,
    COMMON,
    profile.audience === "externo" ? EXTERNAL_RULES : INTERNAL_RULES,
    profile.instructions,
  ].join("\n\n");
}

/** El perfil del usuario, decidido en el servidor con sus roles activos. */
export async function profileOf(userId: string): Promise<Profile | null> {
  const roles = await withUser(userId, async (db) =>
    (
      await db.query<{ r: string }>("select r from unnest($1::text[]) r where app.has_role(r)", [
        PROFILE_ROLES,
      ])
    ).rows.map((x) => x.r),
  );
  return profileForRoles(roles);
}

/** El chat muestra texto llano: quita las marcas de Markdown que se cuelen (negritas, títulos). */
export function plainText(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/(^|\s)\*(\S[^*\n]*?)\*(?=\s|[.,;:]|$)/g, "$1$2")
    .replace(/^#{1,6}\s+/gm, "")
    .trim();
}

/** Ejecuta una herramienta del perfil con la identidad del usuario; nunca una ajena al perfil. */
async function runTool(
  userId: string,
  profile: Profile,
  name: string,
  input: Record<string, unknown>,
  drafts: OwnerDraft[],
): Promise<string> {
  const tool = profile.tools.includes(name) ? TOOLS[name] : undefined;
  if (!tool || (profile.audience === "externo" && tool.audience !== "externo")) {
    throw new Error(`Herramienta no disponible para su rol: ${name}`);
  }
  const result = await withUser(userId, (db) =>
    tool.run({ db, role: profile.role, drafts }, input),
  );
  // Nada de correos ni teléfonos hacia el modelo, venga de donde venga.
  return redactContacts(JSON.stringify(result));
}

export async function askAssistant(
  userId: string,
  turns: AssistantTurn[],
): Promise<{ reply: string; drafts: OwnerDraft[]; profile: string }> {
  const profile = await profileOf(userId);
  if (!profile) throw new HttpError(403, "Su usuario no tiene un asistente asignado");
  if (!turns.length || turns.at(-1)!.role !== "user") {
    throw new HttpError(400, "El último mensaje debe ser del usuario");
  }

  const messages: Param[] = turns.map((t) => ({ role: t.role, content: t.text }));
  const drafts: OwnerDraft[] = [];
  const tools = profile.tools.map((name) => TOOLS[name]!.definition);
  for (let step = 0; step < MAX_STEPS; step++) {
    const message = await callClaude(
      userId,
      "asistente",
      null,
      {
        max_tokens: 4000,
        system: [{ type: "text", text: systemFor(profile), cache_control: { type: "ephemeral" } }],
        tools,
        output_config: { effort: "low" },
        messages,
      },
      profile.key,
    );
    if (message.stop_reason !== "tool_use") {
      const reply = plainText(textOf(message));
      return { reply: reply || "No tengo una respuesta para eso.", drafts, profile: profile.key };
    }
    messages.push({ role: "assistant", content: message.content });
    const results: ToolResult[] = [];
    for (const block of message.content) {
      if (block.type !== "tool_use") continue;
      const input = (block.input ?? {}) as Record<string, unknown>;
      try {
        results.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: await runTool(userId, profile, block.name, input, drafts),
        });
      } catch (error) {
        results.push({
          type: "tool_result",
          tool_use_id: block.id,
          is_error: true,
          content: error instanceof Error ? error.message : "Error",
        });
      }
    }
    messages.push({ role: "user", content: results });
  }
  return {
    reply: "Necesito más pasos de los permitidos. ¿Puede concretar la pregunta?",
    drafts,
    profile: profile.key,
  };
}
