import type {
  GovernanceRequestStatus,
  GovernanceRequestType,
  MembershipRole,
  MembershipStatus,
  ProfileStatus,
} from "@cde/shared";
import { isRoleKey, ROLES } from "../../lib/roles";
import type { StatusTone } from "../../ui";

export const USER_STATUS: Record<ProfileStatus, { label: string; tone: StatusTone }> = {
  active: { label: "Activo", tone: "success" },
  pending: { label: "Pendiente", tone: "warning" },
  suspended: { label: "Suspendido", tone: "danger" },
};

export const MEMBERSHIP_STATUS: Record<MembershipStatus, { label: string; tone: StatusTone }> = {
  active: { label: "Activo", tone: "success" },
  pending: { label: "Pendiente", tone: "warning" },
  revoked: { label: "Revocado", tone: "danger" },
};

export const MEMBERSHIP_ROLE_LABELS: Record<MembershipRole, string> = {
  propietario: "Propietario",
  arquitecto: "Arquitecto",
  contratista: "Contratista",
  revisor: "Revisor",
  control_obras: "Control de Obras",
  observador: "Observador",
};

export const REQUEST_TYPE_LABELS: Record<GovernanceRequestType, string> = {
  new_user: "Nuevo usuario",
  role_assignment: "Asignación de rol",
  ownership_transfer: "Cambio de titularidad",
  intervention: "Intervención en un expediente",
};

export const REQUEST_STATUS: Record<GovernanceRequestStatus, { label: string; tone: StatusTone }> =
  {
    submitted: { label: "Enviada", tone: "info" },
    in_review: { label: "En revisión", tone: "warning" },
    approved: { label: "Aprobada", tone: "success" },
    rejected: { label: "Rechazada", tone: "danger" },
    cancelled: { label: "Retirada", tone: "neutral" },
  };

export function roleLabel(key: string | null | undefined): string {
  if (!key) return "—";
  return isRoleKey(key) ? ROLES[key].label : key.replaceAll("_", " ");
}

/** Acción de auditoría legible (las escriben los triggers con claves en inglés). */
export function auditActionLabel(action: string): string {
  const known: Record<string, string> = {
    insert: "Alta",
    update: "Cambio",
    created: "Alta",
    updated: "Cambio",
    status_changed: "Cambio de estado",
    role_granted: "Rol concedido",
    role_revoked: "Rol retirado",
  };
  return known[action] ?? action.replaceAll("_", " ");
}

export const ENTITY_LABELS: Record<string, string> = {
  profile: "Perfil",
  profiles: "Perfil",
  user_role: "Rol",
  user_roles: "Rol",
  project_member: "Membresía",
  project_members: "Membresía",
  governance_request: "Solicitud",
  governance_requests: "Solicitud",
  property: "Activo",
  properties: "Activo",
  project: "Expediente",
  projects: "Expediente",
};

export function entityLabel(entity: string): string {
  return ENTITY_LABELS[entity] ?? entity.replaceAll("_", " ");
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("es-DO", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Santo_Domingo",
  }).format(date);
}
