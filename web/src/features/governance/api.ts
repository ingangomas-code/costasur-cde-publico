import type {
  AuditResponse,
  GovernanceRequestInput,
  GovernanceRequestStatus,
  GovernanceRequestType,
  GovernanceRequestView,
  GovernanceUser,
  GovernanceUsersResponse,
  MembershipRole,
  MembershipStatus,
  MembershipView,
  ProfileStatus,
  RoleKey,
  UserRoleView,
} from "@cde/shared";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, qs } from "../../lib/api";
import { notificationKeys } from "../notifications/api";
import { projectKeys } from "../projects/api";
import { propertyKeys } from "../properties/api";

/*
 * Gobernanza (Agente C): usuarios, roles, membresías, solicitudes y auditoría.
 * Nada se borra: roles y membresías se desactivan o revocan; las solicitudes se cancelan.
 * Las reglas (quién concede qué, el último administrador, auto-aprobación) viven en la BD.
 */

export type {
  AuditEventView as AuditEvent,
  GovernanceRequestView as GovernanceRequest,
  GovernanceUser,
  MembershipView,
  UserRoleView,
} from "@cde/shared";

export interface UserFilters {
  q?: string;
  status?: ProfileStatus;
}

export interface RequestFilters {
  status?: GovernanceRequestStatus;
  type?: GovernanceRequestType;
}

export interface AuditFilters {
  entityType?: string;
  projectId?: string;
  actorId?: string;
}

export const governanceKeys = {
  all: ["governance"] as const,
  users: (filters: UserFilters = {}) => [...governanceKeys.all, "users", filters] as const,
  requests: (filters: RequestFilters = {}) => [...governanceKeys.all, "requests", filters] as const,
  audit: (filters: AuditFilters = {}) => ["audit", filters] as const,
};

interface Page {
  nextCursor: string | null;
}

const nextPage = (last: Page) => last.nextCursor ?? undefined;

export function useGovernanceUsers(filters: UserFilters = {}, enabled = true) {
  return useInfiniteQuery({
    queryKey: governanceKeys.users(filters),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.get<GovernanceUsersResponse>(
        `/api/governance/users${qs({ ...filters, limit: 100, cursor: pageParam })}`,
      ),
    getNextPageParam: nextPage,
    select: (data) => ({
      users: data.pages.flatMap((page) => page.users),
      hasMore: Boolean(data.pages.at(-1)?.nextCursor),
    }),
    enabled,
  });
}

export function useGovernanceRequests(filters: RequestFilters = {}, enabled = true) {
  return useInfiniteQuery({
    queryKey: governanceKeys.requests(filters),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.get<{ requests: GovernanceRequestView[]; nextCursor: string | null }>(
        `/api/governance/requests${qs({ ...filters, limit: 50, cursor: pageParam })}`,
      ),
    getNextPageParam: nextPage,
    select: (data) => ({
      requests: data.pages.flatMap((page) => page.requests),
      hasMore: Boolean(data.pages.at(-1)?.nextCursor),
    }),
    enabled,
  });
}

export function useAudit(filters: AuditFilters = {}, pageSize = 20) {
  return useInfiniteQuery({
    queryKey: [...governanceKeys.audit(filters), pageSize],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.get<AuditResponse>(`/api/audit${qs({ ...filters, limit: pageSize, cursor: pageParam })}`),
    getNextPageParam: nextPage,
    select: (data) => ({
      events: data.pages.flatMap((page) => page.events),
      hasMore: Boolean(data.pages.at(-1)?.nextCursor),
    }),
  });
}

/** Tras cualquier cambio de gobierno: usuarios, solicitudes, auditoría y avisos (los generan triggers). */
function useInvalidateGovernance() {
  const queryClient = useQueryClient();
  return (extra: Array<readonly unknown[]> = []) =>
    Promise.all(
      [governanceKeys.all, ["audit"], notificationKeys.all, ...extra].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
}

export function useSetUserStatus() {
  const invalidate = useInvalidateGovernance();
  return useMutation({
    mutationFn: (input: { userId: string; status: ProfileStatus }) =>
      api.patch<{ user: GovernanceUser }>(`/api/governance/users/${input.userId}`, {
        status: input.status,
      }),
    onSuccess: () => invalidate(),
  });
}

export function useAssignRole() {
  const invalidate = useInvalidateGovernance();
  return useMutation({
    mutationFn: (input: { userId: string; roleKey: RoleKey; departmentId?: string | null }) =>
      api.post<{ role: UserRoleView }>(`/api/governance/users/${input.userId}/roles`, {
        roleKey: input.roleKey,
        departmentId: input.departmentId || null,
      }),
    onSuccess: () => invalidate(),
  });
}

export function useSetRoleActive() {
  const invalidate = useInvalidateGovernance();
  return useMutation({
    mutationFn: (input: { roleId: string; isActive: boolean }) =>
      api.patch<{ role: UserRoleView }>(`/api/governance/roles/${input.roleId}`, {
        isActive: input.isActive,
      }),
    onSuccess: () => invalidate(),
  });
}

export function useCreateMembership() {
  const invalidate = useInvalidateGovernance();
  return useMutation({
    mutationFn: (input: {
      projectId: string;
      userId: string;
      membershipRole: MembershipRole;
      departmentId?: string | null;
    }) => api.post<{ membership: MembershipView }>("/api/governance/memberships", input),
    onSuccess: (_data, input) => invalidate([projectKeys.detail(input.projectId)]),
  });
}

export function useSetMembershipStatus() {
  const invalidate = useInvalidateGovernance();
  return useMutation({
    mutationFn: (input: { membershipId: string; status: MembershipStatus; projectId?: string }) =>
      api.patch<{ membership: MembershipView }>(
        `/api/governance/memberships/${input.membershipId}`,
        { status: input.status },
      ),
    onSuccess: (_data, input) =>
      invalidate(input.projectId ? [projectKeys.detail(input.projectId)] : []),
  });
}

export function useCreateGovernanceRequest() {
  const invalidate = useInvalidateGovernance();
  return useMutation({
    mutationFn: (input: GovernanceRequestInput) =>
      api.post<{ request: GovernanceRequestView }>("/api/governance/requests", input),
    onSuccess: () => invalidate(),
  });
}

export function useResolveGovernanceRequest() {
  const invalidate = useInvalidateGovernance();
  return useMutation({
    mutationFn: (input: {
      id: string;
      status: "in_review" | "approved" | "rejected";
      decisionNote?: string;
    }) =>
      api.post<{ request: GovernanceRequestView }>(`/api/governance/requests/${input.id}/resolve`, {
        status: input.status,
        decisionNote: input.decisionNote?.trim() || undefined,
      }),
    // Aprobar una transferencia cambia el titular del activo y las membresías.
    onSuccess: () => invalidate([propertyKeys.all, projectKeys.all]),
  });
}

export function useCancelGovernanceRequest() {
  const invalidate = useInvalidateGovernance();
  return useMutation({
    mutationFn: (input: { id: string; note?: string }) =>
      api.post<{ request: GovernanceRequestView }>(`/api/governance/requests/${input.id}/cancel`, {
        note: input.note?.trim() || undefined,
      }),
    onSuccess: () => invalidate(),
  });
}
