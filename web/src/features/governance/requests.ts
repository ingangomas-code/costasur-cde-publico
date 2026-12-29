import type {
  GovernanceRequestInput,
  GovernanceRequestStatus,
  GovernanceRequestType,
  GovernanceRequestView,
  RoleKey,
} from "@cde/shared";

/*
 * Reflejo en la UI de las reglas de app.create/resolve/cancel_governance_request (0031).
 * La BD sigue siendo la autoridad: esto solo decide qué botones se ofrecen y por qué no.
 */

export const OPEN_STATUSES: readonly GovernanceRequestStatus[] = ["submitted", "in_review"];

export function isOpen(status: GovernanceRequestStatus): boolean {
  return OPEN_STATUSES.includes(status);
}

/** Roles que solo concede el Administrador General (guardia 0032). */
export const ADMIN_ONLY_ROLES: readonly RoleKey[] = ["admin_general", "gobernanza"];

export interface Viewer {
  id: string | null;
  roleKeys: readonly RoleKey[];
}

const canGovern = (viewer: Viewer) =>
  viewer.roleKeys.includes("gobernanza") || viewer.roleKeys.includes("admin_general");
const isAdmin = (viewer: Viewer) => viewer.roleKeys.includes("admin_general");

/** app.can_request_governance: quién puede pedir cada tipo de solicitud. */
export function canRequest(viewer: Viewer, type: GovernanceRequestType): boolean {
  if (canGovern(viewer) || viewer.roleKeys.includes("legal")) return true;
  if (type === "intervention")
    return (
      [
        "revision_tecnica",
        "control_obras",
        "electrica",
        "hidrosanitaria",
        "paisajismo",
        "mensura",
        "seguridad",
      ] as const
    ).some((role) => viewer.roleKeys.includes(role));
  if (type === "ownership_transfer") return false;
  return (["control_obras", "revision_tecnica", "arquitecto"] as const).some((role) =>
    viewer.roleKeys.includes(role),
  );
}

export interface RequestActions {
  /** Pasar de «enviada» a «en revisión». */
  review: boolean;
  approve: boolean;
  reject: boolean;
  /** Retirar (solo quien la creó, mientras siga abierta). */
  cancel: boolean;
  /** Por qué no puede aprobar o rechazar, si es el caso. */
  blockedReason: string | null;
}

export function requestActions(
  request: Pick<GovernanceRequestView, "status" | "requested_by" | "target_role">,
  viewer: Viewer,
): RequestActions {
  const open = isOpen(request.status);
  const own = viewer.id !== null && request.requested_by === viewer.id;
  const governor = canGovern(viewer);
  let blockedReason: string | null = null;

  if (open && governor && own) {
    blockedReason = "No puedes resolver una solicitud creada por ti: la resuelve otra persona.";
  } else if (
    open &&
    governor &&
    request.target_role &&
    ADMIN_ONLY_ROLES.includes(request.target_role) &&
    !isAdmin(viewer)
  ) {
    blockedReason = "Solo el Administrador General concede roles de administración o gobernanza.";
  }

  const decide = open && governor && blockedReason === null;
  return {
    review: open && governor && request.status === "submitted",
    approve: decide,
    // Rechazar un rol de administración no lo concede: Gobernanza también puede rechazarlo.
    reject: open && governor && !own,
    cancel: open && own,
    blockedReason,
  };
}

export interface RequestDraft {
  requestType: GovernanceRequestType;
  targetUserId: string;
  targetEmail: string;
  targetDisplayName: string;
  targetRole: RoleKey | "";
  departmentId: string;
  propertyId: string;
  projectId: string;
  notes: string;
}

export const emptyDraft = (
  requestType: GovernanceRequestType = "role_assignment",
): RequestDraft => ({
  requestType,
  targetUserId: "",
  targetEmail: "",
  targetDisplayName: "",
  targetRole: "",
  departmentId: "",
  propertyId: "",
  projectId: "",
  notes: "",
});

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type DraftErrors = Partial<Record<keyof RequestDraft, string>>;

/**
 * Valida el borrador según el tipo y devuelve el cuerpo de POST /api/governance/requests
 * (solo con los campos que aplican) o los errores por campo.
 */
export function buildRequestInput(
  draft: RequestDraft,
): { input: GovernanceRequestInput; errors: null } | { input: null; errors: DraftErrors } {
  const errors: DraftErrors = {};
  const trim = (value: string) => value.trim();
  const input: GovernanceRequestInput = { requestType: draft.requestType };

  if (draft.requestType === "new_user") {
    if (!EMAIL.test(trim(draft.targetEmail))) errors.targetEmail = "Indica un correo válido.";
    if (!trim(draft.targetDisplayName)) errors.targetDisplayName = "El nombre es obligatorio.";
    input.targetEmail = trim(draft.targetEmail).toLowerCase();
    input.targetDisplayName = trim(draft.targetDisplayName);
    if (draft.targetRole) input.targetRole = draft.targetRole;
  }
  if (draft.requestType === "role_assignment") {
    if (!draft.targetUserId) errors.targetUserId = "Elige el usuario.";
    if (!draft.targetRole) errors.targetRole = "Elige el rol solicitado.";
    input.targetUserId = draft.targetUserId || undefined;
    if (draft.targetRole) input.targetRole = draft.targetRole;
  }
  if (draft.requestType === "ownership_transfer") {
    if (!draft.propertyId) errors.propertyId = "Elige el activo.";
    if (!draft.targetUserId) errors.targetUserId = "Elige el nuevo titular.";
    input.propertyId = draft.propertyId || undefined;
    input.targetUserId = draft.targetUserId || undefined;
  }
  if (draft.requestType !== "ownership_transfer" && draft.departmentId) {
    input.departmentId = draft.departmentId;
  }
  if (draft.projectId) input.projectId = draft.projectId;
  if (trim(draft.notes)) input.notes = trim(draft.notes);

  return Object.keys(errors).length ? { input: null, errors } : { input, errors: null };
}

/** A quién afecta la solicitud, en una línea. */
export function requestTarget(request: GovernanceRequestView): string {
  if (request.request_type === "intervention") return request.project_code ?? "Expediente";
  return (
    request.target_user_name ||
    request.target_display_name ||
    request.target_email ||
    "Sin destinatario"
  );
}
