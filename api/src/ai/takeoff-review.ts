/*
 * R5.1 · Revisor del takeoff con IA (ADR 0013). Lee el Formulario de Entrega 01.01 y el takeoff
 * del CDE, y explica cada aviso con cita de la normativa de kb. Marca diferencias; NO decide.
 * Las citas se validan contra los fragmentos enviados: una cita inventada se descarta.
 */
import type { AiCitation, AiReviewItem, AiTakeoffReview } from "@cde/shared";
import { withUser } from "../db.js";
import { HttpError } from "../lib/request.js";
import { callClaude, redactContacts, textOf } from "./claude.js";

interface Fragment extends AiCitation {
  body: string;
}

interface Context {
  project: { project_code: string; project_type: string; phase: string; typology: string | null };
  sector: Record<string, unknown> | null;
  form: Record<string, unknown>;
  takeoff: {
    rule: string;
    label: string;
    value: number | null;
    limit_value: number | null;
    unit: string;
    comparison: string | null;
    result: string;
    source: string;
  }[];
  fragments: Fragment[];
}

const SYSTEM = `Eres el asistente de revisión del Departamento de Planificación y Diseño de Costasur
Casa de Campo (República Dominicana). Ayudas a Arquitectura a leer el Formulario de Entrega
CSD-PLD-FOR-01.01 de un anteproyecto y el takeoff que calcula el CDE contra la normativa
(Convenios Protectores 2013, Manual del Contratista 2026 y Guía de áreas).

Tu tarea:
- Para cada regla del takeoff con resultado «aviso» o «falta_dato», explica en español claro qué
  pide la norma y por qué el valor no la cumple o qué dato falta.
- Señala también diferencias o incoherencias entre los datos del formulario (por ejemplo, áreas
  que no cuadran) con severidad «coherencia».
- Cita SOLO fragmentos de la lista FRAGMENTOS, por su id exacto. Si ninguno respalda una
  explicación, deja las citas vacías y dilo en la explicación: no inventes norma ni artículos.

Límites: no decides. No recomiendes aprobar, devolver ni rechazar; esa decisión es de
Arquitectura y del Comité de Diseño. Fuera de norma no significa rechazo: Costasur decide las
excepciones. Escribe frases breves, sin adornos.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "items"],
  properties: {
    summary: { type: "string", description: "Dos o tres frases: qué revisar primero." },
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["rule", "observation", "explanation", "severity", "citations"],
        properties: {
          rule: { type: "string" },
          observation: { type: "string" },
          explanation: { type: "string" },
          severity: { type: "string", enum: ["aviso", "falta_dato", "coherencia"] },
          citations: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
} as const;

const FRAGMENTS_SQL = `
  with q as (
    select replace(plainto_tsquery('spanish', kb.unaccent_i($1))::text, '&', '|')::tsquery as query
  )
  select f.id, f.document_code, f.section, f.page, f.title, left(f.body, 1200) as body
  from kb.norm_fragments f
  join kb.norm_documents d on d.code = f.document_code
  cross join q
  where q.query::text <> '' and f.tsv @@ q.query
  -- Primero lo más pertinente; ante empate, la norma que prevalece.
  order by ts_rank(f.tsv, q.query) desc, d.prevails desc, f.id
  limit 3`;

async function loadContext(userId: string, projectId: string): Promise<Context> {
  return withUser(userId, async (db) => {
    const allowed = (
      await db.query<{ ok: boolean }>("select app.can_request_ai_review($1) as ok", [projectId])
    ).rows[0]!.ok;
    if (!allowed) throw new HttpError(403, "La revisión asistida la pide Arquitectura");
    const project = (
      await db.query<Context["project"] & { sector_id: string | null }>(
        `select p.project_code, p.project_type, p.phase, sr.typology, pr.sector_id
           from public.projects p
           join public.properties pr on pr.id = p.property_id
           left join kb.sector_rules sr on sr.id = pr.sector_id
          where p.id = $1`,
        [projectId],
      )
    ).rows[0];
    if (!project) throw new HttpError(404, "El expediente no existe");
    const sector = project.sector_id
      ? ((await db.query("select * from kb.sector_rules where id = $1", [project.sector_id]))
          .rows[0] as Record<string, unknown>)
      : null;
    const form = (
      await db.query<{ data: Record<string, unknown> }>(
        "select data from public.delivery_forms where project_id = $1",
        [projectId],
      )
    ).rows[0]?.data;
    if (!form || Object.keys(form).length === 0) {
      throw new HttpError(409, "El expediente no tiene Formulario de Entrega con datos");
    }
    const takeoff = (
      await db.query<Context["takeoff"][number]>(
        `select rule, label, value::float, limit_value::float, unit, comparison, result, source
           from app.delivery_form_takeoff($1)`,
        [projectId],
      )
    ).rows;
    const fragments = new Map<string, Fragment>();
    for (const row of takeoff.filter((r) => r.result !== "cumple")) {
      for (const f of (await db.query<Fragment>(FRAGMENTS_SQL, [row.label])).rows) {
        if (fragments.size < 24) fragments.set(f.id, { ...f, body: redactContacts(f.body) });
      }
    }
    const summary = {
      project_code: project.project_code,
      project_type: project.project_type,
      phase: project.phase,
      typology: project.typology,
    };
    return { project: summary, sector, form, takeoff, fragments: [...fragments.values()] };
  });
}

function prompt(ctx: Context): string {
  const takeoff = ctx.takeoff
    .map(
      (r) =>
        `- ${r.rule} | ${r.label}: ${r.value ?? "sin dato"} ${r.unit} (${r.comparison && r.limit_value !== null ? `debe ser ${r.comparison} ${r.limit_value}` : `límite ${r.limit_value ?? "—"}`}) → ${r.result} [${r.source}]`,
    )
    .join("\n");
  const fragments = ctx.fragments
    .map(
      (f) =>
        `[${f.id}] ${f.document_code} §${f.section}, p. ${f.page ?? "?"} · ${f.title}\n${f.body}`,
    )
    .join("\n\n");
  return [
    `EXPEDIENTE: ${ctx.project.project_code} · tipo ${ctx.project.project_type} · fase ${ctx.project.phase} · tipología ${ctx.project.typology ?? "sin sector"}`,
    `REGLAS DEL SECTOR (Guía de áreas): ${JSON.stringify(ctx.sector)}`,
    `FORMULARIO 01.01 (datos declarados): ${JSON.stringify(ctx.form)}`,
    `TAKEOFF DEL CDE:\n${takeoff}`,
    `FRAGMENTOS:\n${fragments || "(ninguno pertinente)"}`,
  ].join("\n\n");
}

interface Raw {
  summary: string;
  items: {
    rule: string;
    observation: string;
    explanation: string;
    severity: AiReviewItem["severity"];
    citations: string[];
  }[];
}

/** Valida la salida: severidades conocidas y solo citas de fragmentos enviados. */
export function sanitize(
  raw: Raw,
  fragments: Fragment[],
): Pick<AiTakeoffReview, "summary" | "items"> {
  const byId = new Map(fragments.map((f) => [f.id, f]));
  const severities = new Set(["aviso", "falta_dato", "coherencia"]);
  return {
    summary: String(raw.summary ?? "").slice(0, 4000),
    items: (raw.items ?? [])
      .filter((i) => severities.has(i.severity))
      .slice(0, 40)
      .map((i) => ({
        rule: String(i.rule).slice(0, 120),
        observation: String(i.observation).slice(0, 1000),
        explanation: String(i.explanation).slice(0, 2000),
        severity: i.severity,
        citations: [...new Set(i.citations ?? [])]
          .map((id) => byId.get(id))
          .filter((f): f is Fragment => Boolean(f))
          .map(({ body: _body, ...citation }) => citation),
      })),
  };
}

export async function runTakeoffReview(
  userId: string,
  projectId: string,
): Promise<AiTakeoffReview> {
  const ctx = await loadContext(userId, projectId);
  const message = await callClaude(userId, "revision_takeoff", projectId, {
    max_tokens: 16000,
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    messages: [{ role: "user", content: prompt(ctx) }],
  });
  let raw: Raw;
  try {
    raw = JSON.parse(textOf(message)) as Raw;
  } catch {
    throw new HttpError(502, "La IA no devolvió una revisión legible");
  }
  const clean = sanitize(raw, ctx.fragments);
  return withUser(userId, async (db) => {
    const row = (
      await db.query<AiTakeoffReview>(
        "select id, created_at, model, summary, items from app.save_ai_takeoff_review($1, $2, $3, $4::jsonb)",
        [projectId, message.model, clean.summary, JSON.stringify(clean.items)],
      )
    ).rows[0]!;
    return row;
  });
}
