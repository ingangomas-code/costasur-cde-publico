// Tipos del dominio "governance" (Agente C): usuarios, roles, membresías, auditoría,
// notificaciones y solicitudes de gobernanza. Reflejan api/src/routes/{governance,audit,
// notifications,governance-requests}.ts.
import type { MembershipRole, Profile, RoleKey } from "./domain";

export type ProfileStatus = Profile["status"];
export type MembershipStatus = "pending" | "active" | "revoked";

export interface UserRoleView {
  id: string;
  role_key: RoleKey;
  department_id: string | null;
  department_slug: string | null;
  is_active: boolean;
  granted_by: string | null;
  granted_at: string;
}

export interface MembershipView {
  id: string;
  project_id: string;
  project_code: string | null;
  membership_role: MembershipRole;
  department_id: string | null;
  status: MembershipStatus;
  created_at: string;
}

/** GET /api/governance/users */
export interface GovernanceUser extends Profile {
  created_at: string;
  updated_at: string;
  roles: UserRoleView[];
  memberships: MembershipView[];
}
export interface GovernanceUsersResponse {
  users: GovernanceUser[];
  nextCursor: string | null;
}

export interface AuditEventView {
  id: string;
  actor_id: string | null;
  actor_name: string | null;
  project_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}
export interface AuditResponse {
  events: AuditEventView[];
  nextCursor: string | null;
}

export interface NotificationView {
  id: string;
  user_id: string;
  project_id: string | null;
  notification_type: string;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
}
export interface NotificationsResponse {
  notifications: NotificationView[];
  unreadCount: number;
  nextCursor: string | null;
}

export const GOVERNANCE_REQUEST_TYPES = [
  "new_user",
  "role_assignment",
  "ownership_transfer",
  /** [0080] Intervención de Gobernanza en un expediente (se pide desde la ficha). */
  "intervention",
] as const;
export type GovernanceRequestType = (typeof GOVERNANCE_REQUEST_TYPES)[number];
export type GovernanceRequestStatus =
  "submitted" | "in_review" | "approved" | "rejected" | "cancelled";

export interface GovernanceRequestView {
  id: string;
  request_type: GovernanceRequestType;
  status: GovernanceRequestStatus;
  requested_by: string;
  requested_by_name: string | null;
  target_user_id: string | null;
  target_user_name: string | null;
  target_email: string | null;
  target_display_name: string | null;
  target_role: RoleKey | null;
  department_id: string | null;
  project_id: string | null;
  property_id: string | null;
  property_code: string | null;
  project_code?: string | null;
  previous_owner_id: string | null;
  notes: string | null;
  decision_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

/** POST /api/governance/requests */
export interface GovernanceRequestInput {
  requestType: GovernanceRequestType;
  targetUserId?: string;
  targetEmail?: string;
  targetDisplayName?: string;
  targetRole?: RoleKey;
  departmentId?: string;
  propertyId?: string;
  projectId?: string;
  notes?: string;
}
