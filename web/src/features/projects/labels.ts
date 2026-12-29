import {
  PROJECT_PHASES,
  type OperationalStatus,
  type ProjectPhase,
  type ProcedureTrack,
  type ProjectType,
} from "@cde/shared";
import type { StatusTone } from "../../ui";

/** Fases del workflow (gates reales en la BD; la UI solo las refleja). */
export const PHASE_LABELS: Record<ProjectPhase, string> = {
  autorizacion_inicial: "Autorización inicial",
  anteproyecto: "Anteproyecto",
  revision_tecnica: "Comité de Diseño",
  directorio: "Directorio de Planificación",
  planos_tecnicos: "Planos técnicos",
  inicio_obra: "Inicio de obra",
  obra_activa: "Obra activa",
  cierre: "Cierre",
  archivo: "Archivo",
};

export const PHASES = PROJECT_PHASES;

/**
 * Siguiente paso del trámite en cada fase, en lenguaje llano (el propietario lo lee).
 * El CDE revisa e inspecciona el cumplimiento de la normativa; no mide avance de obra.
 */
export const PHASE_NEXT_STEP: Record<ProjectPhase, string> = {
  autorizacion_inicial:
    "Autorizar al profesional en el CDE (o entregar una carta firmada) para abrir el trámite.",
  anteproyecto:
    "El arquitecto prepara y somete el anteproyecto con el Formulario de Entrega; Arquitectura lo revisa.",
  revision_tecnica:
    "El Comité de Diseño revisa el anteproyecto en su sesión y emite su recomendación.",
  directorio: "El Directorio de Planificación decide y emite la Carta de aprobación.",
  planos_tecnicos: "Arquitectura y los departamentos revisan los planos técnicos.",
  inicio_obra:
    "El propietario autoriza a su contratista; ambos aceptan el Registro de Obra y Control de Obras emite la licencia.",
  obra_activa:
    "Control de Obras inspecciona que la obra cumpla la normativa: linderos, retiros, alturas, NPT, verja y horarios.",
  cierre: "Control de Obras hace la inspección final y el acta de terminación.",
  archivo: "Trámite terminado: queda en el historial del activo.",
};

export function phaseIndex(phase: ProjectPhase): number {
  return PROJECT_PHASES.indexOf(phase);
}

/**
 * Recorrido de cada vía (misma regla que internal.phase_after_authorization en la BD): la vía
 * mayor pasa por anteproyecto, Comité y Directorio; paneles va directo a planos técnicos; el
 * registro (mantenimiento, demolición, paisajismo) va directo a inicio de obra.
 */
export function phasesForTrack(track?: ProcedureTrack | null): readonly ProjectPhase[] {
  if (track === "paneles")
    return PROJECT_PHASES.filter(
      (p) => !["anteproyecto", "revision_tecnica", "directorio"].includes(p),
    );
  if (track === "registro")
    return PROJECT_PHASES.filter(
      (p) => !["anteproyecto", "revision_tecnica", "directorio", "planos_tecnicos"].includes(p),
    );
  return PROJECT_PHASES;
}

/** Fase que sigue a la carta de autorización en cada vía. */
export function phaseAfterAuthorization(track?: ProcedureTrack | null): ProjectPhase {
  return track === "paneles"
    ? "planos_tecnicos"
    : track === "registro"
      ? "inicio_obra"
      : "anteproyecto";
}

/** Estado operativo → insignia semántica (BRANDING.md: azul obra activa, ámbar pendiente…). */
export const OPERATIONAL_STATUS: Record<
  OperationalStatus,
  { label: string; tone: StatusTone; icon: string }
> = {
  en_revision: { label: "En revisión", tone: "warning", icon: "rate_review" },
  aprobado: { label: "Aprobado", tone: "success", icon: "verified" },
  pendiente_inspeccion: { label: "Inspección pendiente", tone: "warning", icon: "pending_actions" },
  obra_autorizada: { label: "Obra autorizada", tone: "success", icon: "task_alt" },
  obra_activa: { label: "Obra activa", tone: "info", icon: "construction" },
  critica: { label: "Crítica", tone: "danger", icon: "priority_high" },
  paralizada: { label: "Paralizada", tone: "danger", icon: "block" },
  finalizada: { label: "Obra terminada", tone: "info", icon: "flag" },
  archivada: { label: "Archivada", tone: "neutral", icon: "inventory_2" },
};

export const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  obra_nueva: "Obra nueva",
  remodelacion: "Remodelación o ampliación",
  anexo: "Anexo",
  demolicion: "Demolición",
  mantenimiento: "Mantenimiento",
  paisajismo: "Paisajismo",
  paneles_solares: "Paneles solares",
};

export const PROCEDURE_TRACK_LABELS: Record<ProcedureTrack, string> = {
  mayor: "Anteproyecto, planos técnicos e inicio de obra",
  paneles: "Revisión eléctrica e inicio de obra",
  registro: "Registro directo con Control de Obras",
};

/** Porcentaje con el formato local: "38 %". */
export function formatPercent(value: string | number | null | undefined): string {
  const numeric = Number(value ?? 0) || 0;
  return `${numeric.toLocaleString("es-DO", { maximumFractionDigits: 1 })} %`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("es-DO", { day: "2-digit", month: "short", year: "numeric" });
}
