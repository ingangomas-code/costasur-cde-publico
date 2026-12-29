/*
 * Modelo SIMULADO para desarrollo y demostración (CDE_AI_SIMULADO=true, nunca en producción).
 * No llama a ninguna IA: responde de forma determinista con lo que el CDE le envía, para probar
 * de punta a punta todo lo demás (datos, herramientas con la identidad del usuario, citas
 * validadas, borradores, registro de uso) sin clave ni gasto. Cada respuesta lo dice.
 */
import type { AiMessage, CreateParams } from "./claude.js";

export const SIMULATED_MODEL = "simulado";
const NOTE = "(Respuesta simulada: sin IA real.)";

type Block = { type: string; [key: string]: unknown };

function reply(content: Block[], stop_reason: "end_turn" | "tool_use"): AiMessage {
  return {
    id: `sim_${Date.now()}`,
    type: "message",
    role: "assistant",
    model: SIMULATED_MODEL,
    content,
    stop_reason,
    stop_sequence: null,
    usage: {
      input_tokens: 0,
      output_tokens: 0,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    },
  } as unknown as AiMessage;
}

/** Sin tildes y en minúsculas, para comparar palabras. */
function plain(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Revisión simulada: una observación por regla del takeoff que no cumple, con su cita. */
function review(prompt: string): AiMessage {
  // Cada fragmento con su título y texto, para citar el que menciona la regla.
  const fragments = [...prompt.matchAll(/^\[([a-z0-9-]+)\][^\n]*\n[^\n]*/gm)].map((m) => ({
    id: m[1]!,
    text: plain(m[0]),
  }));
  const cite = (label: string) => {
    const words = plain(label)
      .split(/[^a-z]+/)
      .filter((w) => w.length >= 5);
    const hit = fragments.find((f) => words.some((w) => f.text.includes(w.slice(0, 6))));
    return hit ? [hit.id] : [];
  };
  const rows = [
    // «(límite 30)» o «(debe ser > 15)», según la regla traiga comparación.
    ...prompt.matchAll(
      /^- (\S+) \| ([^:]+): (.+?) \(((?:límite|debe ser) .+?)\) → (aviso|falta_dato)/gm,
    ),
  ];
  const items = rows.map((m) => ({
    rule: m[1]!,
    observation: `${m[2]}: ${m[3]} (${m[4]})`,
    explanation:
      m[5] === "aviso"
        ? "Simulado: el valor declarado no cumple la regla del sector. Revise la norma citada."
        : "Simulado: el formulario no trae este dato.",
    severity: m[5]!,
    citations: cite(m[2]!),
  }));
  const warnings = items.filter((i) => i.severity === "aviso").length;
  const summary = `Revisión simulada: ${warnings} avisos y ${items.length - warnings} datos que faltan. ${NOTE}`;
  return reply([{ type: "text", text: JSON.stringify({ summary, items }) }], "end_turn");
}

const TYPE_BY_WORD: [RegExp, string][] = [
  [/piscina|terraza|anexo/i, "anexo"],
  [/jard[ií]n|paisaj|palma/i, "paisajismo"],
  [/panel|solar/i, "paneles_solares"],
  [/pint|impermeab|manten|repar/i, "mantenimiento"],
  [/demol/i, "demolicion"],
  [/villa|casa nueva|construir/i, "obra_nueva"],
];

/** Herramientas de listado (sin parámetros) con las que el simulado empieza, por perfil. */
const FIRST_TOOLS = [
  "mis_propiedades",
  "mis_expedientes",
  "mi_cola_de_trabajo",
  "agenda_mensura",
  "supervision_departamentos",
];

/** Una línea legible por resultado de herramienta (el simulado no redacta como un modelo). */
function describe(name: string, content: string): string[] {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return [`- ${name}: ${content.slice(0, 120)}`];
  }
  if (name === "mis_propiedades" && Array.isArray(data)) {
    const props = data as { name: string; tramites: { codigo: string; fase: string }[] }[];
    return [
      `Tiene ${props.length} propiedades.`,
      ...props.map(
        (p) =>
          `- ${p.name}: ${p.tramites.map((t) => `${t.codigo} (${t.fase})`).join(", ") || "sin trámites"}`,
      ),
    ];
  }
  if (name === "buscar_normativa" && Array.isArray(data)) {
    const found = data as { titulo: string; documento: string; seccion: string; pagina: number }[];
    return found.length
      ? [
          "Esto dice la normativa:",
          ...found
            .slice(0, 3)
            .map((f) => `- ${f.titulo} (${f.documento} §${f.seccion}, p. ${f.pagina})`),
        ]
      : ["No encontré normativa para esa consulta."];
  }
  if (name === "preparar_borrador") {
    return [
      /guardado/.test(content)
        ? "Le preparé un borrador privado. Revíselo y, si quiere, abra el trámite usted mismo."
        : "No pude preparar el borrador.",
    ];
  }
  if (Array.isArray(data)) return [`- ${name}: ${data.length} resultados.`];
  if (data && typeof data === "object") {
    const o = data as Record<string, unknown>;
    if ("error" in o) return [`- ${String(o.error)}`];
    if ("total" in o)
      return [`- ${name}: ${String(o.total)} pendientes, ${String(o.atrasados ?? 0)} atrasados.`];
    return [`- ${name}: ${Object.keys(o).slice(0, 6).join(", ")}.`];
  }
  return [`- ${name}: listo.`];
}

/** Asistente simulado de cualquier perfil: usa sus herramientas por palabras clave y resume. */
function assistant(params: CreateParams): AiMessage {
  const messages = params.messages;
  const available = new Set((params.tools ?? []).map((t) => (t as { name: string }).name));
  const question = [...messages].reverse().find((m) => typeof m.content === "string")
    ?.content as string;
  const results: { name: string; content: string }[] = [];
  const names = new Map<string, string>();
  for (const m of messages) {
    if (typeof m.content === "string") continue;
    for (const b of m.content as Block[]) {
      if (b.type === "tool_use") names.set(String(b.id), String(b.name));
      if (b.type === "tool_result") {
        results.push({ name: names.get(String(b.tool_use_id)) ?? "", content: String(b.content) });
      }
    }
  }
  const used = new Set(results.map((r) => r.name));
  const call = (name: string, input: Record<string, unknown>) =>
    reply([{ type: "tool_use", id: `sim_t${results.length + 1}`, name, input }], "tool_use");

  const first = FIRST_TOOLS.find((t) => available.has(t));
  if (first && !used.has(first)) return call(first, {});

  if (
    /borrador|prepar/i.test(question) &&
    available.has("preparar_borrador") &&
    !used.has("preparar_borrador")
  ) {
    const props = JSON.parse(
      results.find((r) => r.name === "mis_propiedades")?.content ?? "[]",
    ) as { property_code: string }[];
    if (props[0]) {
      const type = TYPE_BY_WORD.find(([re]) => re.test(question))?.[1] ?? "remodelacion";
      return call("preparar_borrador", {
        codigo_propiedad: props[0].property_code,
        tipo: type,
        titulo: question.slice(0, 80),
        notas: `Borrador simulado a partir de: «${question.slice(0, 300)}».`,
      });
    }
  }
  if (
    /infracci|sanci|multa|horario/i.test(question) &&
    available.has("catalogo_infracciones") &&
    !used.has("catalogo_infracciones")
  ) {
    return call("catalogo_infracciones", {
      consulta: /horario/i.test(question) ? "horario" : "escombros",
    });
  }
  if (
    /norma|retiro|altura|reglament|permit|techo|convenio/i.test(question) &&
    available.has("buscar_normativa") &&
    !used.has("buscar_normativa")
  ) {
    return call("buscar_normativa", { consulta: question.slice(0, 120) });
  }
  if (
    /analit|sancion|comit/i.test(question) &&
    available.has("analitica_normativa") &&
    !used.has("analitica_normativa")
  ) {
    return call("analitica_normativa", {});
  }

  const lines = results.flatMap((r) => describe(r.name, r.content));
  lines.push(NOTE);
  return reply([{ type: "text", text: lines.join("\n") }], "end_turn");
}

export async function simulatedCreate(params: CreateParams): Promise<AiMessage> {
  if (params.output_config?.format) return review(String(params.messages[0]!.content));
  return assistant(params);
}
