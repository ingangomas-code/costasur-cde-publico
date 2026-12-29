import type {
  CalendarActivity,
  CalendarActivityInput,
  CalendarParticipant,
  CalendarSlot,
  CalendarSupervisor,
  EnforcementAction,
  EnforcementStatus,
  EnforcementType,
  ParticipantResponse,
  ProjectDetailResponse,
  SupervisorAssignment,
} from "@cde/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, qs } from "../../lib/api";
import { notificationKeys } from "../notifications/api";
import { projectKeys } from "../projects/api";

/*
 * Calendario nativo, supervisor por expediente y amonestaciones (Agente C, migración 0030).
 * Los solapes, quién programa y quién amonesta los decide la BD; aquí solo se piden y se muestran.
 */

export interface ActivityFilters {
  from: string;
  to: string;
  projectId?: string;
  departmentId?: string;
  supervisorId?: string;
}

export interface SlotQuery {
  durationMinutes: number;
  startDate: string;
  projectId?: string;
  supervisorId?: string;
  departmentId?: string;
  limit?: number;
  dayStart?: string;
  dayEnd?: string;
  days?: number;
}

export const calendarKeys = {
  all: ["calendar"] as const,
  activities: (filters: ActivityFilters) => [...calendarKeys.all, "activities", filters] as const,
  activity: (id: string) => [...calendarKeys.all, "activity", id] as const,
  slots: (query: SlotQuery) => [...calendarKeys.all, "slots", query] as const,
  supervisors: (departmentId?: string) =>
    [...calendarKeys.all, "supervisors", departmentId ?? null] as const,
  projectSupervisor: (projectId: string) =>
    [...projectKeys.detail(projectId), "supervisor"] as const,
  enforcement: (projectId: string) => [...projectKeys.detail(projectId), "enforcement"] as const,
};

export function useCalendarActivities(filters: ActivityFilters) {
  return useQuery({
    queryKey: calendarKeys.activities(filters),
    queryFn: () =>
      api.get<{ activities: CalendarActivity[] }>(`/api/calendar/activities${qs({ ...filters })}`),
    select: (data) => data.activities,
    placeholderData: keepPreviousData,
  });
}

export function useCalendarActivity(id: string | null) {
  return useQuery({
    queryKey: calendarKeys.activity(id ?? ""),
    queryFn: () =>
      api.get<{ activity: CalendarActivity; participants: CalendarParticipant[] }>(
        `/api/calendar/activities/${id}`,
      ),
    enabled: Boolean(id),
  });
}

/** Huecos libres sugeridos por app.find_calendar_slots (solo personal de departamentos). */
export function useCalendarSlots(query: SlotQuery | null) {
  return useQuery({
    queryKey: calendarKeys.slots(query ?? { durationMinutes: 0, startDate: "" }),
    queryFn: () =>
      api.get<{ slots: CalendarSlot[] }>(`/api/calendar/slots${qs({ ...(query ?? {}) })}`),
    select: (data) => data.slots,
    enabled: Boolean(query),
    staleTime: 0,
  });
}

export function useCalendarSupervisors(enabled = true, departmentId?: string) {
  return useQuery({
    queryKey: calendarKeys.supervisors(departmentId),
    queryFn: () =>
      api.get<{ supervisors: CalendarSupervisor[] }>(
        `/api/calendar/supervisors${qs({ departmentId })}`,
      ),
    select: (data) => data.supervisors,
    enabled,
    staleTime: 5 * 60_000,
  });
}

/** Miembros del expediente (para invitar participantes y elegir destinatario). */
export function useProjectMembers(projectId: string | null) {
  return useQuery({
    queryKey: projectKeys.detail(projectId ?? ""),
    queryFn: () => api.get<ProjectDetailResponse>(`/api/projects/${projectId}`),
    select: (data) => data.project.members,
    enabled: Boolean(projectId),
  });
}

export function useProjectSupervisor(projectId: string | null) {
  return useQuery({
    queryKey: calendarKeys.projectSupervisor(projectId ?? ""),
    queryFn: () =>
      api.get<{ assignments: SupervisorAssignment[] }>(`/api/projects/${projectId}/supervisor`),
    select: (data) => data.assignments,
    enabled: Boolean(projectId),
  });
}

export function useEnforcementActions(projectId: string | null, enabled = true) {
  return useQuery({
    queryKey: calendarKeys.enforcement(projectId ?? ""),
    queryFn: () =>
      api.get<{ actions: EnforcementAction[] }>(`/api/projects/${projectId}/enforcement-actions`),
    select: (data) => data.actions,
    enabled: Boolean(projectId) && enabled,
    retry: false,
  });
}

/** Tras cambiar la agenda: actividades, huecos y avisos (las notificaciones las crea la BD). */
function useInvalidateCalendar() {
  const queryClient = useQueryClient();
  return (extra: Array<readonly unknown[]> = []) =>
    Promise.all(
      [calendarKeys.all, notificationKeys.all, ...extra].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
}

export function useCreateActivity() {
  const invalidate = useInvalidateCalendar();
  return useMutation({
    mutationFn: (input: CalendarActivityInput) =>
      api.post<{ activity: CalendarActivity }>("/api/calendar/activities", input),
    onSuccess: () => invalidate(),
  });
}

export function useRescheduleActivity() {
  const invalidate = useInvalidateCalendar();
  return useMutation({
    mutationFn: (input: { id: string; startsAt: string; endsAt: string }) =>
      api.post<{ activity: CalendarActivity }>(`/api/calendar/activities/${input.id}/reschedule`, {
        startsAt: input.startsAt,
        endsAt: input.endsAt,
      }),
    onSuccess: () => invalidate(),
  });
}

export function useSetActivityStatus() {
  const invalidate = useInvalidateCalendar();
  return useMutation({
    mutationFn: (input: {
      id: string;
      status: "scheduled" | "in_progress" | "completed" | "cancelled";
    }) =>
      api.post<{ activity: CalendarActivity }>(`/api/calendar/activities/${input.id}/status`, {
        status: input.status,
      }),
    onSuccess: () => invalidate(),
  });
}

export function useAddParticipant() {
  const invalidate = useInvalidateCalendar();
  return useMutation({
    mutationFn: (input: {
      activityId: string;
      userId: string;
      participantRole?: "attendee" | "observer";
    }) =>
      api.post<{ participants: CalendarParticipant[] }>(
        `/api/calendar/activities/${input.activityId}/participants`,
        { userId: input.userId, participantRole: input.participantRole ?? "attendee" },
      ),
    onSuccess: () => invalidate(),
  });
}

export function useRespondActivity() {
  const invalidate = useInvalidateCalendar();
  return useMutation({
    mutationFn: (input: {
      activityId: string;
      response: Exclude<ParticipantResponse, "pending">;
    }) =>
      api.post(`/api/calendar/activities/${input.activityId}/response`, {
        response: input.response,
      }),
    onSuccess: () => invalidate(),
  });
}

export function useAssignSupervisor(projectId: string) {
  const invalidate = useInvalidateCalendar();
  return useMutation({
    mutationFn: (input: { supervisorId: string; notes?: string }) =>
      api.post<{ assignment: SupervisorAssignment }>(`/api/projects/${projectId}/supervisor`, {
        supervisorId: input.supervisorId,
        notes: input.notes?.trim() || undefined,
      }),
    onSuccess: () => invalidate([calendarKeys.projectSupervisor(projectId)]),
  });
}

export function useCreateEnforcement(projectId: string) {
  const invalidate = useInvalidateCalendar();
  return useMutation({
    mutationFn: (input: {
      actionType: EnforcementType;
      title: string;
      description: string;
      recipientId: string;
      activityId?: string | null;
      dueAt?: string | null;
    }) =>
      api.post<{ action: EnforcementAction }>(
        `/api/projects/${projectId}/enforcement-actions`,
        input,
      ),
    onSuccess: () => invalidate([calendarKeys.enforcement(projectId)]),
  });
}

export function useSetEnforcementStatus(projectId: string) {
  const invalidate = useInvalidateCalendar();
  return useMutation({
    mutationFn: (input: {
      id: string;
      status: Exclude<EnforcementStatus, "draft">;
      note?: string;
    }) =>
      api.post<{ action: EnforcementAction }>(`/api/enforcement-actions/${input.id}/status`, {
        status: input.status,
        note: input.note?.trim() || undefined,
      }),
    onSuccess: () => invalidate([calendarKeys.enforcement(projectId)]),
  });
}
