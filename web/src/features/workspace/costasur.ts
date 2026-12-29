import type { CorrespondenceResponse, CostasurDocument, CostasurMessage } from "@cde/shared";
import { CATEGORY_LABELS } from "../documents/labels";

/*
 * Documentación del visor (0090): lo que Costasur emite (cartas, licencias, informes) y sus
 * avisos sobre el expediente. La base decide qué ve cada quien; aquí solo se presenta.
 */

export type CostasurPick = { kind: "document"; id: string } | { kind: "message"; id: string };

const DOCUMENT_ICONS: Partial<Record<string, string>> = {
  carta_directorio: "verified",
  licencia: "badge",
  inspeccion: "fact_check",
  acta_terminacion: "task_alt",
  registro_obra: "assignment",
};

export function documentIcon(document: CostasurDocument): string {
  return DOCUMENT_ICONS[document.category] ?? "description";
}

/** Papeles de quien presenta los formularios del expediente (app.participant_label, 0091). */
const SUBMITTERS = ["Arquitecto", "Contratista", "Propietario", "Participante"];

/** Formulario del expediente: lo presentó un participante, no un área de Costasur. */
export function isForm(document: CostasurDocument): boolean {
  return SUBMITTERS.includes(document.issuer);
}

export function documentKind(document: CostasurDocument): string {
  return CATEGORY_LABELS[document.category] ?? "Documento";
}

const MESSAGE_VIEW: Record<string, { label: string; icon: string }> = {
  review_decision: { label: "Revisión documental", icon: "rate_review" },
  project_status_update: { label: "Estado del expediente", icon: "campaign" },
  status_proposal: { label: "Propuesta de cambio", icon: "campaign" },
  license_update: { label: "Licencia", icon: "badge" },
  license_expiring: { label: "Vencimiento de licencia", icon: "event_busy" },
  contractor_request_status: { label: "Solicitud de obra", icon: "engineering" },
  survey: { label: "Mensura", icon: "straighten" },
  enforcement_action: { label: "Medida de cumplimiento", icon: "report" },
  incident_update: { label: "Incidencia", icon: "report" },
};

export function messageView(message: CostasurMessage) {
  return MESSAGE_VIEW[message.notification_type] ?? { label: "Aviso", icon: "chat" };
}

/** Trámites que terminan en licencia de obra (la Documentación anuncia cuándo llega). */
const LICENSED_TYPES = ["obra_nueva", "remodelacion", "anexo"];

/** Lo que Costasur emitirá más adelante y todavía no está: hoy, la licencia de obra. */
export function upcoming(data: CorrespondenceResponse, projectType: string) {
  if (!LICENSED_TYPES.includes(projectType)) return [];
  if (data.documents.some((document) => document.category === "licencia")) return [];
  return [
    { id: "licencia", title: "Licencia de obra", hint: "Se emite al autorizar el inicio de obra" },
  ];
}

/**
 * Qué se abre al entrar: la carta o el documento más reciente. Nunca un aviso: abrirlo lo marca
 * leído, y eso lo decide quien lo abre.
 */
export function firstPick(data: CorrespondenceResponse): CostasurPick | null {
  const document = data.documents[0] ?? data.forms?.[0] ?? data.others?.[0];
  return document ? { kind: "document", id: document.id } : null;
}

/** Texto del aviso sin el código del expediente delante («CDE-DEMO-002: …»): ya se sabe. */
export function messageText(message: CostasurMessage): string {
  return message.body.replace(/^[A-Z0-9-]+:\s*/, "");
}

export function unreadCount(data: CorrespondenceResponse | undefined): number {
  return data?.messages.filter((message) => !message.read_at).length ?? 0;
}

const DATE = new Intl.DateTimeFormat("es-DO", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "America/Santo_Domingo",
});

export function shortDate(value: string): string {
  return DATE.format(new Date(value));
}
