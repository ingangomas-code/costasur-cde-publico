/*
 * Herramientas del asistente por rol (R5 ampliado, ADR 0013). Todas se ejecutan con la
 * identidad de quien pregunta (RLS) y devuelven JSON breve.
 *
 * Audiencia:
 *   - «externo»: aptas para propietarios, arquitectos y contratistas. Devuelven SOLO campos
 *     elegidos uno a uno (nada de filas completas): fase y estado en lenguaje llano, lo que le toca,
 *     normativa pública. Nunca comentarios internos, trabajo de los departamentos ni datos de otros.
 *   - «interno»: solo para el personal de Costasur (cola de trabajo, resumen técnico del
 *     expediente, supervisión, analítica, sanciones). Un perfil externo no puede tenerlas: lo
 *     comprueban el motor y las pruebas.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { PROJECT_TYPES, type OwnerDraft } from "@cde/shared";
import type pg from "pg";

export type Audience = "externo" | "interno";

export interface ToolContext {
  db: pg.PoolClient;
  /** Rol del perfil (propietario, arquitecto, contratista…), para «lo que le toca». */
  role: string;
  drafts: OwnerDraft[];
}

export interface AssistantTool {
  audience: Audience;
  definition: Anthropic.Beta.Messages.BetaTool;
  run: (ctx: ToolContext, input: Record<string, unknown>) => Promise<unknown>;
}

const NO_INPUT = {
  type: "object",
  additionalProperties: false,
  properties: {},
  required: [],
} as const;
const str = (description: string) => ({ type: "string", description });

export const PHASE_LABEL: Record<string, { label: string; next: string }> = {
  autorizacion_inicial: {
    label: "Autorización inicial",
    next: "Autorizar al profesional en el CDE (o entregar una carta firmada).",
  },
  anteproyecto: {
    label: "Anteproyecto",
    next: "El arquitecto prepara y somete el anteproyecto; Arquitectura lo revisa.",
  },
  revision_tecnica: {
    label: "Comité de Diseño",
    next: "El Comité de Diseño revisa el anteproyecto en su sesión.",
  },
  directorio: {
    label: "Directorio de Planificación",
    next: "El Directorio decide y emite la Carta de aprobación.",
  },
  planos_tecnicos: {
    label: "Planos técnicos",
    next: "Arquitectura y los departamentos revisan los planos técnicos.",
  },
  inicio_obra: {
    label: "Inicio de obra",
    next: "Autorizar al contratista; aceptar el Registro de Obra; Control de Obras emite la licencia.",
  },
  obra_activa: {
    label: "Obra activa",
    next: "Control de Obras inspecciona que la obra cumpla la normativa.",
  },
  cierre: {
    label: "Cierre",
    next: "Acta de terminación, as built y la inspección final de Control de Obras.",
  },
  archivo: { label: "Archivo", next: "Trámite terminado." },
};
const phase = (p: string) => PHASE_LABEL[p]?.label ?? p;
const plain = (s: string | null) => (s ?? "").replaceAll("_", " ");

/** Expediente por código, solo si quien pregunta participa en él (RLS + membresía activa). */
async function myProject(db: pg.PoolClient, code: unknown) {
  return (
    await db.query<{
      id: string;
      project_code: string;
      title: string;
      phase: string;
      operational_status: string;
      project_type: string;
    }>(
      `select p.id, p.project_code, p.title, p.phase, p.operational_status, p.project_type
         from public.projects p
        where p.project_code = $1
          and exists (select 1 from public.project_members pm
                       where pm.project_id = p.id and pm.user_id = app.current_user_id() and pm.status = 'active')`,
      [String(code ?? "")],
    )
  ).rows[0];
}

/** Expediente por código para el personal interno (lo que su RLS le deja ver). */
async function visibleProject(db: pg.PoolClient, code: unknown) {
  return (
    await db.query<{
      id: string;
      project_code: string;
      title: string;
      phase: string;
      operational_status: string;
      project_type: string;
    }>(
      `select p.id, p.project_code, p.title, p.phase, p.operational_status, p.project_type
         from public.projects p where p.project_code = $1 and app.can_access_project(p.id)`,
      [String(code ?? "")],
    )
  ).rows[0];
}

const NOT_FOUND = { error: "No encuentro ese expediente entre los que usted puede ver." };

/** Lo que significa cada estado de un punto de Mensura para el contratista. */
const SURVEY_TODO: Record<string, string> = {
  pendiente: "Por pedir: solicítela en el CDE con 10 días laborables de anticipación.",
  no_conforme: "Mensura la encontró no conforme: corrija y vuelva a solicitarla.",
  solicitada: "Pedida: Mensura debe confirmar la fecha.",
  sin_confirmar:
    "Pedida, pero Mensura no confirmó en el plazo: puede escalarla desde el expediente para pedir autorización para proceder.",
  escalada: "Escalada: Control de Obras decide si autoriza proceder sin la inspección.",
  programada: "Programada: tenga la obra limpia y accesible ese día.",
};

export const TOOLS: Record<string, AssistantTool> = {
  // ------------------------------------------------------------------ externas (y comunes)
  mis_propiedades: {
    audience: "externo",
    definition: {
      name: "mis_propiedades",
      description: "Propiedades del propietario y sus trámites con su fase.",
      input_schema: NO_INPUT,
      strict: true,
    },
    run: async ({ db }) => {
      const rows = (
        await db.query<{
          property_code: string;
          name: string;
          sector: string | null;
          tramites: { codigo: string; titulo: string; fase: string }[];
        }>(
          `select p.property_code, p.name, p.sector,
                  coalesce((select jsonb_agg(jsonb_build_object('codigo', pr.project_code, 'titulo', pr.title, 'fase', pr.phase)
                            order by pr.created_at desc) from public.projects pr where pr.property_id = p.id), '[]'::jsonb) as tramites
             from public.properties p where p.owner_user_id = app.current_user_id() order by p.property_code`,
        )
      ).rows;
      return rows.map((r) => ({
        ...r,
        tramites: r.tramites.map((t) => ({ ...t, fase: phase(t.fase) })),
      }));
    },
  },
  mis_expedientes: {
    audience: "externo",
    definition: {
      name: "mis_expedientes",
      description:
        "Expedientes en los que el usuario participa, con su fase y su papel en cada uno.",
      input_schema: NO_INPUT,
      strict: true,
    },
    run: async ({ db }) =>
      (
        await db.query<{
          codigo: string;
          titulo: string;
          fase: string;
          mi_papel: string;
          propiedad: string;
        }>(
          `select p.project_code as codigo, p.title as titulo, p.phase as fase, pm.membership_role as mi_papel,
                  pr.property_code as propiedad
             from public.project_members pm
             join public.projects p on p.id = pm.project_id
             join public.properties pr on pr.id = p.property_id
            where pm.user_id = app.current_user_id() and pm.status = 'active' and p.phase <> 'archivo'
            order by p.updated_at desc limit 30`,
        )
      ).rows.map((r) => ({ ...r, fase: phase(r.fase) })),
  },
  estado_expediente: {
    audience: "externo",
    definition: {
      name: "estado_expediente",
      description:
        "Fase, estado y siguiente paso de un expediente en el que participa, y lo que le toca a él.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: { codigo: str("Código del expediente, p. ej. CDE-DEMO-001.") },
        required: ["codigo"],
      },
      strict: true,
    },
    run: async ({ db, role }, input) => {
      const p = await myProject(db, input.codigo);
      if (!p) return NOT_FOUND;
      const leToca: string[] = [];
      if (p.phase === "inicio_obra" && (role === "propietario" || role === "contratista")) {
        const reg = (
          await db.query<{ owner: boolean; contractor: boolean }>(
            `select owner_accepted_at is not null as owner, contractor_accepted_at is not null as contractor
               from public.works_registrations where project_id = $1`,
            [p.id],
          )
        ).rows[0];
        if (role === "propietario" && !reg?.owner)
          leToca.push("Aceptar el Registro de Obra 01.05.");
        if (role === "contratista" && !reg?.contractor)
          leToca.push("Llenar y aceptar el Registro de Obra 01.05.");
      }
      return {
        codigo: p.project_code,
        titulo: p.title,
        fase: phase(p.phase),
        estado: plain(p.operational_status),
        siguiente_paso: PHASE_LABEL[p.phase]?.next ?? "",
        le_toca: leToca,
      };
    },
  },
  mis_pendientes_tramite: {
    audience: "externo",
    definition: {
      name: "mis_pendientes_tramite",
      description:
        "Para el arquitecto que tramita: lo que falta para cerrar la etapa de un expediente y los documentos que le devolvieron con su motivo.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: { codigo: str("Código del expediente.") },
        required: ["codigo"],
      },
      strict: true,
    },
    run: async ({ db }, input) => {
      const p = await myProject(db, input.codigo);
      if (!p) return NOT_FOUND;
      const submitter = (
        await db.query<{ ok: boolean }>("select app.is_project_submitter($1) as ok", [p.id])
      ).rows[0]!.ok;
      if (!submitter)
        return { error: "Solo quien tramita el expediente ve sus pendientes de etapa." };
      const missing = (await db.query<{ m: string[] }>("select app.stage_missing($1) as m", [p.id]))
        .rows[0]!.m;
      const returned = (
        await db.query<{ documento: string; motivo: string | null }>(
          `select d.title as documento, v.rejection_reason as motivo
             from public.documents d join public.document_versions v on v.id = d.current_version_id
            where d.project_id = $1 and v.cde_state = 'wip' and v.rejected_at is not null
            order by v.rejected_at desc limit 10`,
          [p.id],
        )
      ).rows;
      return {
        codigo: p.project_code,
        fase: phase(p.phase),
        falta_para_cerrar: missing,
        devueltos: returned,
      };
    },
  },
  mis_pendientes_obra: {
    audience: "externo",
    definition: {
      name: "mis_pendientes_obra",
      description:
        "Para el contratista: puntos de Mensura por pedir o programados, vigencia de la licencia y sus sanciones por saldar en un expediente.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: { codigo: str("Código del expediente.") },
        required: ["codigo"],
      },
      strict: true,
    },
    run: async ({ db }, input) => {
      const p = await myProject(db, input.codigo);
      if (!p) return NOT_FOUND;
      const result: Record<string, unknown> = { codigo: p.project_code, fase: phase(p.phase) };
      if (["obra_activa", "cierre"].includes(p.phase)) {
        const survey = (
          await db.query<{
            s: {
              points: {
                name: string;
                state: string;
                request: { scheduled_on: string | null } | null;
              }[];
            };
          }>("select app.survey_status($1) as s", [p.id])
        ).rows[0]!.s;
        result.mensura = survey.points
          .filter((pt) => !["verificada", "autorizada"].includes(pt.state))
          .map((pt) => ({
            punto: pt.name,
            estado: plain(pt.state),
            que_significa: SURVEY_TODO[pt.state] ?? "",
            programada: pt.request?.scheduled_on ?? null,
          }));
        const license = (
          await db.query<{
            s: { license: { expires_at: string | null; days_left: number | null } | null };
          }>("select app.license_status($1) as s", [p.id])
        ).rows[0]!.s;
        result.licencia = {
          vence: license.license?.expires_at ?? null,
          dias_restantes: license.license?.days_left ?? null,
        };
      }
      result.mis_sanciones_por_saldar = (
        await db.query<{ codigo: string; motivo: string; vence: string | null; estado: string }>(
          `select e.infraction_code as codigo, e.title as motivo, e.payment_due::text as vence, e.settlement as estado
             from public.project_enforcement_actions e
            where e.project_id = $1 and e.recipient_id = app.current_user_id()
              and e.infraction_code is not null and e.settlement in ('pendiente', 'cargada_cuenta')`,
          [p.id],
        )
      ).rows;
      return result;
    },
  },
  buscar_normativa: {
    audience: "externo",
    definition: {
      name: "buscar_normativa",
      description:
        "Busca en la normativa de Costasur (Convenios 2013, Manual 2026, Guía de áreas). Devuelve fragmentos con documento, sección y página.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: { consulta: str("Palabras clave o pregunta en español.") },
        required: ["consulta"],
      },
      strict: true,
    },
    run: async ({ db }, input) => {
      const rows = (
        await db.query(
          // Cualquiera de las palabras, por pertinencia.
          `with q as (
             select replace(plainto_tsquery('spanish', kb.unaccent_i($1))::text, '&', '|')::tsquery as query
           )
           select f.document_code as documento, d.title as titulo_documento, f.section as seccion,
                  f.page as pagina, f.title as titulo, left(f.body, 2200) as texto,
                  length(f.body) > 2200 as texto_recortado
             from kb.norm_fragments f join kb.norm_documents d on d.code = f.document_code cross join q
            where q.query::text <> '' and f.tsv @@ q.query
            order by ts_rank(f.tsv, q.query) desc, d.prevails desc limit 4`,
          [String(input.consulta ?? "").slice(0, 200)],
        )
      ).rows;
      return rows.length ? rows : { resultado: "Sin fragmentos para esa búsqueda." };
    },
  },
  reglas_sector: {
    audience: "externo",
    definition: {
      name: "reglas_sector",
      description:
        "Reglas de la Guía de áreas de un sector (retiros, altura, niveles, NPT, techo plano). Se busca por nombre del sector.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: { sector: str("Nombre del sector, p. ej. Riomar o Punta Aguila 1.") },
        required: ["sector"],
      },
      strict: true,
    },
    run: async ({ db }, input) => {
      const row = (
        await db.query(
          `select s.name as sector, s.typology as tipologia, s.setback_front_m as retiro_frontal_m,
                  s.setback_rear_m as retiro_posterior_m, s.setback_side_m as retiro_lateral_m,
                  s.max_height_m as altura_maxima_m, s.max_levels as niveles_maximos, s.max_npt_m as npt_maximo_m,
                  s.flat_roof_max_pct as techo_plano_max_pct, s.is_villa_point as punto_de_villa, s.source as fuente,
                  (select f.page from kb.norm_fragments f
                    where f.document_code = 'CONVENIOS-2013' and f.title = 'Guía de áreas' limit 1) as pagina_fuente
             from kb.sector_rules s
            where kb.unaccent_i(lower(s.name)) = kb.unaccent_i(lower($1)) or s.id = lower($1)
            limit 1`,
          [String(input.sector ?? "").trim()],
        )
      ).rows[0];
      return row ?? { error: "No encuentro ese sector en la Guía de áreas." };
    },
  },
  catalogo_infracciones: {
    audience: "externo",
    definition: {
      name: "catalogo_infracciones",
      description:
        "Tarifario de infracciones del Manual 2026 §9 (código, descripción, monto de referencia en USD). Busca por palabra.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: { consulta: str("Palabra clave, p. ej. horario, escombros, verja.") },
        required: ["consulta"],
      },
      strict: true,
    },
    run: async ({ db }, input) =>
      (
        await db.query(
          `select code as codigo, section as seccion, description as infraccion,
                  reference_amount_usd::float as monto_referencia_usd, unit as unidad
             from kb.infractions
            where kb.unaccent_i(description) ilike '%' || kb.unaccent_i($1) || '%' or code ilike '%' || $1 || '%'
            order by code limit 8`,
          [String(input.consulta ?? "").slice(0, 80)],
        )
      ).rows,
  },
  preparar_borrador: {
    audience: "externo",
    definition: {
      name: "preparar_borrador",
      description:
        "Guarda un borrador privado de trámite para que el propietario lo revise. No abre ni somete nada.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          codigo_propiedad: str("Código de la propiedad (de mis_propiedades)."),
          tipo: { type: "string", enum: [...PROJECT_TYPES] },
          titulo: str("Título corto del trámite."),
          notas: str("Lo que el propietario quiere hacer y lo que deberá preparar."),
        },
        required: ["codigo_propiedad", "tipo", "titulo", "notas"],
      },
      strict: true,
    },
    run: async ({ db, drafts }, input) => {
      const property = (
        await db.query<{ id: string; property_code: string }>(
          "select id, property_code from public.properties where property_code = $1 and owner_user_id = app.current_user_id()",
          [String(input.codigo_propiedad ?? "")],
        )
      ).rows[0];
      if (!property) return { error: "Esa propiedad no es suya." };
      const draft = (
        await db.query<OwnerDraft>(
          "select id, property_id, project_type, title, notes, created_at from app.save_owner_draft($1, $2, $3, $4)",
          [
            property.id,
            input.tipo,
            String(input.titulo ?? "").slice(0, 160),
            String(input.notas ?? "").slice(0, 4000),
          ],
        )
      ).rows[0]!;
      drafts.push({ ...draft, property_code: property.property_code });
      return {
        guardado: true,
        nota: "Borrador privado. El propietario decide si abre el trámite.",
      };
    },
  },

  // ------------------------------------------------------------------ internas (Costasur)
  mi_cola_de_trabajo: {
    audience: "interno",
    definition: {
      name: "mi_cola_de_trabajo",
      description:
        "Trabajo pendiente del departamento del usuario (revisiones, inspecciones, solicitudes) con días hábiles y si va atrasado.",
      input_schema: NO_INPUT,
      strict: true,
    },
    run: async ({ db }) => {
      const rows = (
        await db.query<{
          kind: string;
          project_code: string;
          title: string;
          business_days: number;
          limit_days: number;
          overdue: boolean;
          responsible_name: string | null;
        }>(
          "select kind, project_code, title, business_days, limit_days, overdue, responsible_name from app.my_workload()",
        )
      ).rows;
      const item = (r: (typeof rows)[number]) => ({
        tipo: r.kind,
        expediente: r.project_code,
        tarea: r.title,
        dias_habiles: r.business_days,
        plazo_dias_habiles: r.limit_days,
        vence_hoy: !r.overdue && r.business_days >= r.limit_days,
        responsable: r.responsible_name,
      });
      const late = rows.filter((r) => r.overdue);
      const onTime = rows.filter((r) => !r.overdue);
      return {
        total: rows.length,
        total_atrasados: late.length,
        total_en_plazo: onTime.length,
        orden: "Cada lista va de la más urgente a la menos urgente.",
        criterio_de_atraso:
          "Revisiones y solicitudes: atrasadas cuando superan su plazo en días hábiles desde que llegaron. Inspecciones programadas: atrasadas cuando pasó la fecha programada sin hacerse; sus días hábiles cuentan desde esa fecha. Inspecciones sin programar: atrasadas a los 10 días hábiles de solicitadas.",
        atrasados: late.slice(0, 20).map(item),
        en_plazo_mas_proximos: onTime
          .sort((a, b) => b.business_days - b.limit_days - (a.business_days - a.limit_days))
          .slice(0, 10)
          .map(item),
      };
    },
  },
  resumen_expediente: {
    audience: "interno",
    definition: {
      name: "resumen_expediente",
      description:
        "Resumen técnico interno de un expediente: fase, lo que falta para cerrar la etapa, avisos del takeoff, Comité/Directorio, modificación, alerta de alcance, cierre y Mensura.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: { codigo: str("Código del expediente.") },
        required: ["codigo"],
      },
      strict: true,
    },
    run: async ({ db }, input) => {
      const p = await visibleProject(db, input.codigo);
      if (!p) return NOT_FOUND;
      const one = async <T>(sql: string) => (await db.query<{ r: T }>(sql, [p.id])).rows[0]?.r;
      const hasForm = (
        await db.query("select 1 from public.delivery_forms where project_id = $1", [p.id])
      ).rowCount;
      const takeoff = hasForm
        ? (
            await db.query<{
              label: string;
              value: number | null;
              limit_value: number | null;
              comparison: string | null;
              result: string;
            }>(
              `select label, value::float, limit_value::float, comparison, result
                 from app.delivery_form_takeoff($1) where result <> 'cumple'`,
              [p.id],
            )
          ).rows
        : [];
      const board = (
        await db.query<{ stage: string; decision: string | null; decided_at: string | null }>(
          `select stage, decision, decided_at::date::text as decided_at from public.project_board_reviews
            where project_id = $1 order by created_at desc limit 2`,
          [p.id],
        )
      ).rows;
      const mod = await one<{
        open: { reason: string } | null;
        scope_alert: { note: string } | null;
      }>("select app.modification_status($1) as r");
      const closure = ["obra_activa", "cierre"].includes(p.phase)
        ? await one<{ missing: string[] }>("select app.closure_status($1) as r")
        : null;
      return {
        codigo: p.project_code,
        titulo: p.title,
        tipo: plain(p.project_type),
        fase: phase(p.phase),
        estado: plain(p.operational_status),
        falta_para_cerrar_etapa: await one<string[]>("select app.stage_missing($1) as r"),
        takeoff_fuera_de_norma: takeoff.map((t) => ({
          regla: t.label,
          valor: t.value,
          regla_dice:
            t.comparison && t.limit_value !== null
              ? `${t.comparison} ${t.limit_value}`
              : t.limit_value,
          resultado: t.result,
        })),
        comite_directorio: board,
        modificacion_abierta: mod?.open?.reason ?? null,
        alerta_de_alcance: mod?.scope_alert?.note ?? null,
        falta_para_cerrar_obra: closure?.missing ?? null,
      };
    },
  },
  agenda_comite: {
    audience: "interno",
    definition: {
      name: "agenda_comite",
      description:
        "Expedientes en el Comité de Diseño y en el Directorio, con su sesión y los días de espera.",
      input_schema: NO_INPUT,
      strict: true,
    },
    run: async ({ db }) =>
      (
        await db.query(
          `select pr.project_code as expediente, pr.title as titulo, pr.phase as fase, r.session_at::date::text as sesion,
                  coalesce(app.board_waiting_days(pr.id), 0) as dias_esperando
             from public.projects pr
             join public.project_board_reviews r on r.project_id = pr.id and r.decided_at is null
            where pr.phase in ('revision_tecnica', 'directorio') and app.can_access_project(pr.id)
            order by r.session_at nulls last limit 30`,
        )
      ).rows.map((r: { fase: string }) => ({ ...r, fase: phase(r.fase) })),
  },
  agenda_mensura: {
    audience: "interno",
    definition: {
      name: "agenda_mensura",
      description:
        "Solicitudes de inspección de Mensura abiertas, con su plazo de respuesta y fecha.",
      input_schema: NO_INPUT,
      strict: true,
    },
    run: async ({ db }) =>
      (
        await db.query(
          `select project_code as expediente, checkpoint_name as punto, state as estado,
                  requested_for::text as pedida_para, response_due::text as responder_antes,
                  business_days_left as dias_habiles_para_responder, scheduled_on::text as programada
             from app.survey_agenda() limit 30`,
        )
      ).rows,
  },
  sanciones_pendientes: {
    audience: "interno",
    definition: {
      name: "sanciones_pendientes",
      description:
        "Sanciones del catálogo sin saldar en los expedientes que Control de Obras supervisa.",
      input_schema: NO_INPUT,
      strict: true,
    },
    run: async ({ db }) =>
      (
        await db.query(
          `select pr.project_code as expediente, e.infraction_code as codigo, e.title as infraccion,
                  e.reference_amount_usd::float as monto_referencia_usd, e.payment_due::text as vence,
                  e.settlement as estado
             from public.project_enforcement_actions e join public.projects pr on pr.id = e.project_id
            where e.infraction_code is not null and e.settlement in ('pendiente', 'cargada_cuenta')
            order by e.payment_due limit 30`,
        )
      ).rows,
  },
  propuestas_estatus: {
    audience: "interno",
    definition: {
      name: "propuestas_estatus",
      description: "Propuestas abiertas de cambio de estatus solar → villa que detectó el CDE.",
      input_schema: NO_INPUT,
      strict: true,
    },
    run: async ({ db }) =>
      (
        await db.query(
          `select property_code as propiedad, sector, project_code as expediente, trigger_kind as motivo,
                  detail as detalle, detected_at::date::text as detectada
             from app.status_proposal_list(false) limit 30`,
        )
      ).rows,
  },
  supervision_departamentos: {
    audience: "interno",
    definition: {
      name: "supervision_departamentos",
      description:
        "Para Administración y Gobernanza: trabajo pendiente y atrasado de cada departamento y el más antiguo.",
      input_schema: NO_INPUT,
      strict: true,
    },
    run: async ({ db }) =>
      (
        await db.query(
          `select department_name as departamento, pending as pendientes, overdue as atrasados,
                  oldest_days as mas_antiguo_dias
             from app.department_workload_summary()`,
        )
      ).rows,
  },
  analitica_normativa: {
    audience: "interno",
    definition: {
      name: "analitica_normativa",
      description:
        "Para Administración y Gobernanza: sanciones por sección, cumplimiento por tipología y días del Comité al Directorio.",
      input_schema: NO_INPUT,
      strict: true,
    },
    run: async ({ db }) => (await db.query("select app.normative_analytics() as r")).rows[0]!.r,
  },
};
