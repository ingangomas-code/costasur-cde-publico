import type {
  CalendarActivityStatus,
  CalendarActivityType,
  CalendarVisibility,
  EnforcementStatus,
  EnforcementType,
  ParticipantResponse,
  ParticipantRole,
  RoleKey,
} from "@cde/shared";
import type { StatusTone } from "../../ui";

export const ACTIVITY_TYPE_LABELS: Record<CalendarActivityType, string> = {
  directorio: "Directorio",
  reunion: "Reunión",
  cita_propietario: "Cita con propietario",
  cita_arquitecto: "Cita con arquitecto",
  cita_contratista: "Cita con contratista",
  visita: "Visita",
  inspeccion: "Inspección",
  revision: "Revisión",
  seguimiento: "Seguimiento",
  otra: "Otra actividad",
};

/** Color de la etiqueta en la rejilla (tokens de marca y semánticos, sin colores sueltos). */
export const ACTIVITY_TYPE_CLASSES: Record<CalendarActivityType, string> = {
  directorio: "bg-ink text-white",
  reunion: "bg-brand-blue-soft text-brand-blue-strong",
  cita_propietario: "bg-accent-soft text-accent-strong",
  cita_arquitecto: "bg-info-soft text-info",
  cita_contratista: "bg-warning-soft text-warning",
  visita: "bg-accent text-white",
  inspeccion: "bg-warning-strong text-white",
  revision: "bg-info text-white",
  seguimiento: "bg-success-soft text-success",
  otra: "bg-neutral-soft text-neutral",
};

export const ACTIVITY_STATUS: Record<CalendarActivityStatus, { label: string; tone: StatusTone }> =
  {
    scheduled: { label: "Programada", tone: "info" },
    in_progress: { label: "En curso", tone: "warning" },
    completed: { label: "Completada", tone: "success" },
    cancelled: { label: "Cancelada", tone: "neutral" },
    rescheduled: { label: "Reprogramada", tone: "info" },
  };

export const VISIBILITY_LABELS: Record<CalendarVisibility, string> = {
  project_members: "Miembros del expediente",
  department_internal: "Interna del departamento",
  participants: "Solo participantes",
};

export const PARTICIPANT_ROLE_LABELS: Record<ParticipantRole, string> = {
  organizer: "Organiza",
  supervisor: "Supervisa",
  attendee: "Asiste",
  observer: "Observa",
};

export const RESPONSE_STATUS: Record<ParticipantResponse, { label: string; tone: StatusTone }> = {
  pending: { label: "Sin responder", tone: "neutral" },
  accepted: { label: "Acepta", tone: "success" },
  declined: { label: "Rechaza", tone: "danger" },
  tentative: { label: "Tentativa", tone: "warning" },
};

export const ENFORCEMENT_TYPE_LABELS: Record<EnforcementType, string> = {
  amonestacion: "Amonestación",
  sancion: "Sanción",
};

export const ENFORCEMENT_STATUS: Record<EnforcementStatus, { label: string; tone: StatusTone }> = {
  draft: { label: "Borrador", tone: "neutral" },
  issued: { label: "Emitida", tone: "danger" },
  responded: { label: "Respondida", tone: "warning" },
  resolved: { label: "Resuelta", tone: "success" },
  cancelled: { label: "Anulada", tone: "neutral" },
};

/** Roles que app.is_calendar_staff deja programar (más el Administrador General). */
export const CALENDAR_STAFF_ROLES: readonly RoleKey[] = [
  "revision_tecnica",
  "control_obras",
  "legal",
  "electrica",
  "hidrosanitaria",
  "paisajismo",
  "mensura",
  "seguridad",
  "admin_general",
];

export function isCalendarStaff(roleKeys: readonly RoleKey[]): boolean {
  return roleKeys.some((role) => CALENDAR_STAFF_ROLES.includes(role));
}

/** Amonestaciones: las gestiona Control de Obras; Gobernanza y Administración las consultan. */
export function canSeeEnforcement(roleKeys: readonly RoleKey[]): boolean {
  return roleKeys.some((role) => ["control_obras", "gobernanza", "admin_general"].includes(role));
}

export function canManageEnforcement(roleKeys: readonly RoleKey[]): boolean {
  return roleKeys.includes("control_obras");
}

export const DURATION_OPTIONS = [
  { value: "30", label: "30 minutos" },
  { value: "60", label: "1 hora" },
  { value: "90", label: "1 hora 30 minutos" },
  { value: "120", label: "2 horas" },
  { value: "180", label: "3 horas" },
];
