import type { ProjectPhase } from "@cde/shared";
import { PHASE_LABELS } from "../projects/labels";
import type { WorkflowEvent } from "../projects/api";

/*
 * Textos de la línea de tiempo. Qué eventos ve cada persona lo decide la BD (el propietario
 * solo recibe los marcados como visibles para él); aquí solo se traducen a lenguaje llano.
 */

export type TimelineEvent = WorkflowEvent & { metadata?: Record<string, unknown> | null };

const EVENT_LABELS: Record<string, string> = {
  project_created: "Expediente abierto",
  project_update: "Actualización del expediente",
  document_registered: "Documento registrado",
  document_version_added: "Nueva versión de documento",
  document_submitted: "Documento sometido a revisión",
  review_submitted: "Revisión registrada",
  contractor_authorized: "Contratista autorizado",
  contractor_request_created: "Solicitud del contratista",
  contractor_request_resolved: "Solicitud del contratista resuelta",
  logbook_entry_added: "Visita registrada en bitácora",
  incident_reported: "Incidencia reportada",
  incident_updated: "Incidencia actualizada",
  inspection_scheduled: "Inspección programada",
  inspection_updated: "Inspección actualizada",
  license_created: "Licencia registrada",
  license_updated: "Licencia actualizada",
  status_changed: "Cambio de estado de la obra",
  supervisor_assigned: "Supervisor asignado",
  ownership_transferred: "Transferencia de titularidad",
  // Autorización, anteproyecto y aprobaciones (R2).
  authorization_confirmed: "Autorización del propietario confirmada",
  authorization_evidence: "Evidencia de autorización registrada",
  authorization_letter_archived: "Carta de autorización archivada",
  submitters_set: "Tramitadores designados",
  delivery_form_submitted: "Formulario de Entrega sometido",
  stage_completed: "Etapa completada",
  committee_scheduled: "Sesión del Comité de Diseño programada",
  committee_recommendation: "Recomendación del Comité de Diseño",
  board_decision: "Decisión del Directorio de Planificación",
  executive_areas_declared: "Programa de áreas declarado",
  coherence_returned: "Programa de áreas devuelto",
  version_sealed: "Juego de planos sellado",
  permit_updated: "Permiso actualizado",
  panel_spec_submitted: "Ficha de paneles sometida",
  // Inicio y ejecución de obra (R3).
  works_registration_saved: "Registro de Obra guardado",
  works_registration_accepted: "Registro de Obra aceptado",
  works_registration_check: "Comprobación de Control de Obras",
  works_registration_superseded: "Registro de Obra sustituido",
  works_started: "Inicio de obra autorizado",
  survey_requested: "Inspección de Mensura solicitada",
  survey_scheduled: "Inspección de Mensura programada",
  survey_rescheduled: "Inspección de Mensura reprogramada",
  survey_result: "Resultado de Mensura",
  survey_escalated: "Autorización para proceder pedida",
  survey_proceed_authorized: "Autorizado a proceder sin inspección",
  license_expired: "Licencia vencida",
  license_extension_requested: "Prórroga solicitada",
  license_extension_decided: "Prórroga decidida",
  status_proposal_decided: "Cambio de estatus decidido",
  modification_opened: "Modificación abierta",
  modification_approved: "Modificación aprobada",
  modification_rejected: "Modificación rechazada",
  modification_withdrawn: "Modificación retirada",
  track_escalated: "Cambio a trámite mayor",
  scope_growth_flagged: "Obra paralizada: el alcance excede el mantenimiento",
  infraction_issued: "Sanción emitida",
  infraction_settled: "Sanción saldada",
  infraction_charged: "Sanción cargada a la cuenta de servicios",
  calendar_activity_created: "Actividad programada",
  calendar_activity_rescheduled: "Actividad reprogramada",
  calendar_activity_status: "Actividad actualizada",
  // Cierre y límites del título (R4).
  closure_requested: "Cierre de obra solicitado",
  debris_inspected: "Inspección de retiro de escombros",
  works_closed: "Obra cerrada",
  boundary_requested: "Validación de límites solicitada",
  boundary_limit_confirmed: "Límite del título confirmado por Mensura",
  boundary_proposal_submitted: "Propuesta de límites sometida",
  boundary_evaluated: "Propuesta de límites evaluada",
  annex_area_decided: "Área anexa decidida por el Directorio",
  boundary_confirmed: "Confirmación escrita de límites",
  boundary_withdrawn: "Validación de límites retirada",
};

export function eventTitle(event: TimelineEvent): string {
  // Un evento nuevo sin traducir no se muestra con su clave interna.
  if (event.event_type.startsWith("enforcement_action")) return "Medida de Control de Obras";
  return EVENT_LABELS[event.event_type] ?? "Actividad del expediente";
}

/**
 * Detalle legible: fase nueva o el comentario del evento. El CDE no mide avance de obra, así
 * que un cambio de porcentaje no se describe.
 */
export function eventDetail(event: TimelineEvent): string | null {
  const meta = event.metadata ?? {};
  if (event.event_type === "project_update") {
    const before = meta.phase_before as ProjectPhase | undefined;
    const after = meta.phase_after as ProjectPhase | undefined;
    if (after && before !== after) return `Pasa a ${PHASE_LABELS[after] ?? after}.`;
  }
  return event.comment;
}
