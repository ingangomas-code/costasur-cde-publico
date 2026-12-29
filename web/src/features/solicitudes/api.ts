import type { ProjectRequestType, ProjectSolicitudes, SolicitudInboxItem } from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { modificationKey } from "../modification/api";
import { projectKeys } from "../projects/api";

/** «+ Solicitudes» del expediente abierto (migración 0084). */
export const solicitudesKey = (projectId: string) =>
  [...projectKeys.detail(projectId), "solicitudes"] as const;
export const inboxKey = ["solicitudes", "bandeja"] as const;

export function useSolicitudes(projectId: string, enabled = true) {
  return useQuery({
    queryKey: solicitudesKey(projectId),
    queryFn: () => api.get<ProjectSolicitudes>(`/api/projects/${projectId}/solicitudes`),
    enabled,
  });
}

export function useSolicitudesInbox() {
  return useQuery({
    queryKey: inboxKey,
    queryFn: () => api.get<{ items: SolicitudInboxItem[] }>("/api/solicitudes/bandeja"),
  });
}

/** Toda decisión refresca el expediente, sus modificaciones y la bandeja del departamento. */
function useSolicitudMutation<I>(
  projectId: string | null,
  request: (input: I) => Promise<ProjectSolicitudes>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (state) => {
      void queryClient.invalidateQueries({ queryKey: inboxKey });
      if (projectId) {
        queryClient.setQueryData(solicitudesKey(projectId), state);
        void queryClient.invalidateQueries({ queryKey: modificationKey(projectId) });
        void queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
      } else {
        void queryClient.invalidateQueries({ queryKey: projectKeys.all });
      }
    },
  });
}

export const useProposeChange = (projectId: string) =>
  useSolicitudMutation(projectId, (description: string) =>
    api.post<ProjectSolicitudes>(`/api/projects/${projectId}/propuestas`, { description }),
  );

export const useDecideProposal = (projectId: string | null) =>
  useSolicitudMutation(projectId, (input: { id: string; accept: boolean; note?: string }) =>
    api.post<ProjectSolicitudes>(`/api/propuestas/${input.id}/decision`, {
      accept: input.accept,
      note: input.note || undefined,
    }),
  );

export const useWithdrawProposal = (projectId: string) =>
  useSolicitudMutation(projectId, (id: string) =>
    api.post<ProjectSolicitudes>(`/api/propuestas/${id}/retirar`),
  );

export interface NewRequest {
  type: ProjectRequestType;
  department?: "control_obras" | "arquitectura";
  subject: string;
  details: string;
  dateFrom?: string;
  dateTo?: string;
  timeFrom?: string;
  timeTo?: string;
}

export const useCreateRequest = (projectId: string) =>
  useSolicitudMutation(projectId, (input: NewRequest) =>
    api.post<ProjectSolicitudes>(`/api/projects/${projectId}/solicitudes`, {
      ...input,
      dateFrom: input.dateFrom || undefined,
      dateTo: input.dateTo || undefined,
      timeFrom: input.timeFrom || undefined,
      timeTo: input.timeTo || undefined,
    }),
  );

export const useDecideRequest = (projectId: string | null) =>
  useSolicitudMutation(
    projectId,
    (input: { id: string; approve: boolean; note?: string; scheduledAt?: string }) =>
      api.post<ProjectSolicitudes>(`/api/solicitudes/${input.id}/decision`, {
        approve: input.approve,
        note: input.note || undefined,
        scheduledAt: input.scheduledAt || undefined,
      }),
  );

export const useCancelRequest = (projectId: string) =>
  useSolicitudMutation(projectId, (id: string) =>
    api.post<ProjectSolicitudes>(`/api/solicitudes/${id}/cancelar`),
  );
