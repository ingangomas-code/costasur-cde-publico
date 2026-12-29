// Tipos del dominio "calendar" (Agente C): calendario nativo, supervisor por expediente y
// amonestaciones. Reflejan api/src/routes/calendar.ts y db/migrations/0030_calendar.sql.

export const CALENDAR_ACTIVITY_TYPES = [
  "directorio",
  "reunion",
  "cita_propietario",
  "cita_arquitecto",
  "cita_contratista",
  "visita",
  "inspeccion",
  "revision",
  "seguimiento",
  "otra",
] as const;
export type CalendarActivityType = (typeof CALENDAR_ACTIVITY_TYPES)[number];
export type CalendarActivityStatus =
  "scheduled" | "in_progress" | "completed" | "cancelled" | "rescheduled";
export type CalendarVisibility = "department_internal" | "project_members" | "participants";
export type ParticipantRole = "organizer" | "supervisor" | "attendee" | "observer";
export type ParticipantResponse = "pending" | "accepted" | "declined" | "tentative";

export interface CalendarActivity {
  id: string;
  project_id: string | null;
  project_code: string | null;
  project_title: string | null;
  department_id: string | null;
  department_name: string | null;
  organizer_id: string;
  organizer_name: string | null;
  supervisor_id: string | null;
  supervisor_name: string | null;
  contractor_request_id: string | null;
  inspection_id: string | null;
  activity_type: CalendarActivityType;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  location: string | null;
  status: CalendarActivityStatus;
  visibility: CalendarVisibility;
  created_at: string;
  updated_at: string;
}

export interface CalendarParticipant {
  id: string;
  activity_id: string;
  user_id: string;
  display_name: string | null;
  participant_role: ParticipantRole;
  response_status: ParticipantResponse;
  created_at: string;
}

/** POST /api/calendar/activities */
export interface CalendarActivityInput {
  projectId?: string | null;
  departmentId?: string | null;
  supervisorId?: string | null;
  activityType: CalendarActivityType;
  title: string;
  startsAt: string;
  endsAt: string;
  description?: string | null;
  allDay?: boolean;
  location?: string | null;
  visibility?: CalendarVisibility;
  contractorRequestId?: string | null;
  inspectionId?: string | null;
}

export interface CalendarSlot {
  starts_at: string;
  ends_at: string;
}

export interface CalendarSupervisor {
  id: string;
  display_name: string;
  email: string;
  department_id: string | null;
  department_name: string | null;
  role_key: string;
}

export interface SupervisorAssignment {
  id: string;
  project_id: string;
  supervisor_id: string;
  supervisor_name: string | null;
  assigned_by: string;
  status: "active" | "revoked";
  notes: string | null;
  assigned_at: string;
  revoked_at: string | null;
}

export type EnforcementType = "amonestacion" | "sancion";
export type EnforcementStatus = "draft" | "issued" | "responded" | "resolved" | "cancelled";

export interface EnforcementAction {
  id: string;
  project_id: string;
  activity_id: string | null;
  incident_id: string | null;
  action_type: EnforcementType;
  status: EnforcementStatus;
  title: string;
  description: string;
  recipient_id: string;
  recipient_name: string | null;
  created_by: string;
  issued_by: string | null;
  issued_at: string | null;
  due_at: string | null;
  response: string | null;
  responded_at: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution: string | null;
  created_at: string;
  updated_at: string;
  /** R3.5: infracción del catálogo (kb.infractions); null en amonestaciones sin catálogo. */
  infraction_code: string | null;
  quantity: string | null;
  /** 1 = primera vez; 2 o más = reincidencia (×2). */
  occurrence: number | null;
  /** Monto de REFERENCIA en USD: el CDE no cobra (G8, ADR 0011). */
  reference_amount_usd: string | null;
  payment_due: string | null;
  settlement: EnforcementSettlement | null;
  settled_at: string | null;
  settlement_note: string | null;
}

export type EnforcementSettlement = "pendiente" | "saldada" | "cargada_cuenta";
