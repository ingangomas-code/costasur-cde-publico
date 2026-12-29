import type { ProjectPhase, SurveyResult, SurveyState } from "@cde/shared";
import type { StatusTone } from "../../ui";

export type SurveyAudience = "contratista" | "control" | "mensura" | "lectura";

/** Una sola regla para todas las pantallas: los puntos de control se ven con la obra activa. */
export function showsSurvey(project: { phase: ProjectPhase }) {
  return project.phase === "obra_activa" || project.phase === "cierre";
}

export const SURVEY_STATE: Record<SurveyState, { label: string; tone: StatusTone; icon: string }> =
  {
    pendiente: { label: "Pendiente", tone: "neutral", icon: "radio_button_unchecked" },
    solicitada: { label: "Solicitada", tone: "info", icon: "schedule_send" },
    sin_confirmar: { label: "Sin confirmar", tone: "danger", icon: "alarm" },
    escalada: { label: "Escalada", tone: "warning", icon: "priority_high" },
    programada: { label: "Programada", tone: "info", icon: "event" },
    verificada: { label: "Verificada", tone: "success", icon: "check_circle" },
    no_conforme: { label: "No conforme", tone: "danger", icon: "cancel" },
    autorizada: { label: "Autorizada sin inspección", tone: "warning", icon: "verified_user" },
  };

/**
 * Lo que ve quien solo consulta (el propietario): sin la coordinación interna entre el
 * contratista, Mensura y Control de Obras (sin confirmar, escalada, extraordinaria).
 */
export function surveyStateForReader(state: SurveyState) {
  if (state === "sin_confirmar" || state === "escalada") return SURVEY_STATE.solicitada;
  return SURVEY_STATE[state];
}

export const RESULT_LABELS: Record<SurveyResult, string> = {
  conforme: "Conforme",
  con_observaciones: "Conforme con observaciones",
  no_conforme: "No conforme",
};

const DAY = new Intl.DateTimeFormat("es-DO", { dateStyle: "medium", timeZone: "UTC" });
/** «2027-09-30» → «30 sept 2027» sin desplazarse por la zona horaria. */
export const formatDay = (value: string) => DAY.format(new Date(`${value}T00:00:00Z`));

/** «faltan 3 días hábiles» / «vencida hace 2 días hábiles». */
export function deadlineText(daysLeft: number | null): string {
  if (daysLeft === null) return "";
  if (daysLeft < 0)
    return `vencida hace ${-daysLeft} ${-daysLeft === 1 ? "día hábil" : "días hábiles"}`;
  if (daysLeft === 0) return "vence hoy";
  return `faltan ${daysLeft} ${daysLeft === 1 ? "día hábil" : "días hábiles"}`;
}

/** Fecha de hoy en Casa de Campo (aaaa-mm-dd). */
export function todayInSantoDomingo(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(now);
}
