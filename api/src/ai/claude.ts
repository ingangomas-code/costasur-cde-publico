/*
 * Cliente de Claude para los asistentes del CDE (R5, ADR 0013).
 *
 * - La clave solo se lee del .env del servidor (ANTHROPIC_API_KEY). Sin clave, la IA está
 *   apagada: aiEnabled() es falso y las rutas responden 503 con un mensaje claro.
 * - Tope de gasto: antes de cada llamada se compara el gasto estimado del día (todo el CDE) con
 *   CDE_AI_DAILY_USD y las llamadas de la persona con CDE_AI_USER_DAILY_CALLS. Cada respuesta
 *   queda registrada en public.ai_usage con sus tokens y su costo estimado.
 * - Modelo claude-opus-5-5 con el respaldo del servidor ante un rechazo (fallbacks "default").
 * - Ninguna llamada ocurre dentro de una transacción de la base: los datos se leen antes y se
 *   guardan después.
 */
import Anthropic from "@anthropic-ai/sdk";
import { config } from "../config.js";
import { withUser } from "../db.js";
import { HttpError } from "../lib/request.js";
import { simulatedCreate } from "./simulated.js";

export type AiModel = typeof config.CDE_AI_MODEL_REVISION;
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export type AiFeature = "revision_takeoff" | "asistente";
export type CreateParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
export type AiMessage = Anthropic.Beta.Messages.BetaMessage;
type Create = (params: CreateParams) => Promise<AiMessage>;

let testCreate: Create | null = null;
let client: Anthropic | null = null;

/** Solo pruebas: sustituye la llamada real por una simulada (null la quita). */
export function setAiCreateForTests(create: Create | null) {
  testCreate = create;
}

export function aiEnabled(): boolean {
  return Boolean(testCreate || config.ANTHROPIC_API_KEY || config.CDE_AI_SIMULADO);
}

/** El modelo es el simulado (desarrollo): la web lo avisa. */
export function aiSimulated(): boolean {
  return !testCreate && !config.ANTHROPIC_API_KEY && config.CDE_AI_SIMULADO;
}

function create(): Create {
  if (testCreate) return testCreate;
  if (aiSimulated()) return simulatedCreate;
  // Salvaguarda: dentro de las pruebas nunca se llama a la IA real, aunque haya clave.
  if (process.env.NODE_TEST_CONTEXT || process.env.VITEST) {
    throw new HttpError(503, "Las pruebas no llaman a la IA real: use setAiCreateForTests");
  }
  if (!config.ANTHROPIC_API_KEY) {
    throw new HttpError(503, "La IA no está activada: falta la clave de la API en el servidor");
  }
  client ??= new Anthropic({ apiKey: config.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 120_000 });
  const c = client;
  return (params) => c.beta.messages.create(params);
}

/** Precios de referencia (USD por millón de tokens; escritura en caché = 1,25 × entrada). */
const PRICES: Record<
  string,
  { input: number; output: number; cacheWrite: number; cacheRead: number }
> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
};

/** Modelo de cada función: la revisión (precisión) y el chat (rapidez y costo). */
export function modelFor(feature: AiFeature): AiModel {
  return feature === "revision_takeoff"
    ? config.CDE_AI_MODEL_REVISION
    : config.CDE_AI_MODEL_ASISTENTE;
}

/**
 * Costo estimado. Si respondió un modelo de respaldo sin precio conocido, se estima con el
 * precio del modelo pedido (el tope es una guía; el de la consola de Anthropic es el real).
 */
export function estimateCostUsd(
  usage: Anthropic.Beta.Messages.BetaUsage,
  model: string,
  requested: string = model,
): number {
  const price = PRICES[model] ?? PRICES[requested] ?? PRICES["claude-opus-5-5"]!;
  const m = 1_000_000;
  return (
    (usage.input_tokens * price.input) / m +
    (usage.output_tokens * price.output) / m +
    ((usage.cache_creation_input_tokens ?? 0) * price.cacheWrite) / m +
    ((usage.cache_read_input_tokens ?? 0) * price.cacheRead) / m
  );
}

/** 503 sin clave; 429 si se alcanzó el tope del día (de todo el CDE o de la persona). */
export async function assertAiBudget(userId: string) {
  if (!aiEnabled()) {
    throw new HttpError(503, "La IA no está activada: falta la clave de la API en el servidor");
  }
  const today = await withUser(userId, async (db) => {
    const row = (
      await db.query<{ u: { spent_usd: string; my_calls: number } }>(
        "select app.ai_usage_today() as u",
      )
    ).rows[0]!.u;
    return { spent: Number(row.spent_usd), calls: Number(row.my_calls) };
  });
  if (today.spent >= config.CDE_AI_DAILY_USD) {
    throw new HttpError(429, "Se alcanzó el tope diario de gasto de la IA del CDE. Vuelva mañana.");
  }
  if (today.calls >= config.CDE_AI_USER_DAILY_CALLS) {
    throw new HttpError(429, "Alcanzó su límite diario de consultas a la IA. Vuelva mañana.");
  }
}

/**
 * Una llamada a Claude: añade modelo, respaldo y caché; registra el uso; traduce los errores
 * del SDK a respuestas HTTP. Devuelve el mensaje (el que llama revisa stop_reason).
 */
export async function callClaude(
  userId: string,
  feature: AiFeature,
  projectId: string | null,
  params: Omit<CreateParams, "model" | "betas" | "fallbacks">,
  profile: string | null = null,
): Promise<AiMessage> {
  let message: AiMessage;
  try {
    message = await create()({
      ...params,
      model: modelFor(feature),
      betas: [FALLBACK_BETA],
      fallbacks: "default",
    });
  } catch (error) {
    throw translate(error);
  }
  const usage = message.usage;
  await withUser(userId, (db) =>
    db.query("select app.record_ai_usage($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)", [
      feature,
      projectId,
      message.model,
      usage.input_tokens,
      usage.output_tokens,
      usage.cache_read_input_tokens ?? 0,
      usage.cache_creation_input_tokens ?? 0,
      estimateCostUsd(usage, message.model, modelFor(feature)).toFixed(4),
      message.stop_reason,
      profile,
    ]),
  );
  if (message.stop_reason === "refusal") {
    throw new HttpError(422, "El asistente no puede responder a esa consulta.");
  }
  return message;
}

function translate(error: unknown): Error {
  if (error instanceof HttpError) return error;
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError
  ) {
    return new HttpError(503, "La clave de la API de IA no es válida o no tiene permiso");
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new HttpError(429, "La IA está ocupada. Inténtelo de nuevo en un momento.");
  }
  if (error instanceof Anthropic.BadRequestError) {
    return new HttpError(502, "La IA rechazó la solicitud del CDE");
  }
  if (error instanceof Anthropic.APIConnectionError || error instanceof Anthropic.APIError) {
    return new HttpError(503, "No fue posible contactar con la IA");
  }
  return error instanceof Error ? error : new Error("Error de la IA");
}

/**
 * Quita correos y teléfonos de un texto antes de enviarlo al modelo. La normativa oficial trae
 * contactos de personal de Costasur (p. ej. a quién pedir Mensura): no hacen falta para explicar
 * la norma y no deben salir del CDE.
 */
export function redactContacts(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[correo]")
    .replace(/(?:\+?1[\s.-]?)?\(?(?:809|829|849)\)?[\s.-]?\d{3}[\s.-]?\d{4}/g, "[teléfono]");
}

/** Texto de la respuesta (los bloques de texto unidos). */
export function textOf(message: AiMessage): string {
  return message.content
    .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}
