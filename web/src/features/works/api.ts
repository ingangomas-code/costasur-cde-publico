import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, qs } from "../../lib/api";
import { projectKeys } from "../projects/api";
import type {
  ContractorRequest,
  Incident,
  Inspection,
  License,
  LogbookEntry,
  RequestStatus,
} from "./types";

/*
 * Obra (Agente B): solicitudes del contratista, bitácora física, incidencias, inspecciones y
 * licencias. Todo lo que cuelga de un expediente usa el prefijo projectKeys.detail(id), así que
 * invalidar el expediente refresca también su obra.
 */

export const worksKeys = {
  requests: (projectId: string) => [...projectKeys.detail(projectId), "requests"] as const,
  inbox: (status?: RequestStatus) => ["requests", "inbox", status ?? "all"] as const,
  logbook: (projectId: string) => [...projectKeys.detail(projectId), "logbook"] as const,
  incidents: (projectId: string) => [...projectKeys.detail(projectId), "incidents"] as const,
  inspections: (projectId: string) => [...projectKeys.detail(projectId), "inspections"] as const,
  licenses: (projectId: string) => [...projectKeys.detail(projectId), "licenses"] as const,
};

function useInvalidate() {
  const queryClient = useQueryClient();
  return (projectId?: string) =>
    Promise.all([
      projectId ? queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }) : null,
      queryClient.invalidateQueries({ queryKey: ["requests"] }),
      queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
    ]);
}

// ---- Solicitudes del contratista ------------------------------------------------------------

export function useProjectRequests(projectId: string) {
  return useQuery({
    queryKey: worksKeys.requests(projectId),
    queryFn: () =>
      api.get<{ requests: ContractorRequest[] }>(`/api/projects/${projectId}/requests`),
    select: (data) => data.requests,
  });
}

/** Bandeja de Control de Obras. */
export function useRequestsInbox(status?: RequestStatus) {
  return useQuery({
    queryKey: worksKeys.inbox(status),
    queryFn: () => api.get<{ requests: ContractorRequest[] }>(`/api/requests${qs({ status })}`),
    select: (data) => data.requests,
  });
}

export function useCreateRequest(projectId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: {
      requestType: ContractorRequest["request_type"];
      requestedDate?: string;
      description?: string;
    }) => api.post<{ request: ContractorRequest }>(`/api/projects/${projectId}/requests`, input),
    onSuccess: () => invalidate(projectId),
  });
}

export function useResolveRequest() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: {
      id: string;
      projectId: string;
      status: RequestStatus;
      comment?: string;
    }) =>
      api.post<{ request: ContractorRequest }>(`/api/requests/${input.id}/resolve`, {
        status: input.status,
        comment: input.comment,
      }),
    onSuccess: (_data, input) => invalidate(input.projectId),
  });
}

// ---- Bitácora, incidencias, inspecciones, licencias -----------------------------------------

export function useLogbook(projectId: string) {
  return useQuery({
    queryKey: worksKeys.logbook(projectId),
    queryFn: () => api.get<{ entries: LogbookEntry[] }>(`/api/projects/${projectId}/logbook`),
    select: (data) => data.entries,
  });
}

export function useAddLogbookEntry(projectId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: {
      title: string;
      description: string;
      entryDate?: string;
      progressPercent?: number;
      weather?: string;
    }) => api.post<{ entry: LogbookEntry }>(`/api/projects/${projectId}/logbook`, input),
    onSuccess: () => invalidate(projectId),
  });
}

export function useIncidents(projectId: string) {
  return useQuery({
    queryKey: worksKeys.incidents(projectId),
    queryFn: () => api.get<{ incidents: Incident[] }>(`/api/projects/${projectId}/incidents`),
    select: (data) => data.incidents,
  });
}

export function useReportIncident(projectId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: { title: string; description: string; severity: Incident["severity"] }) =>
      api.post<{ incident: Incident }>(`/api/projects/${projectId}/incidents`, input),
    onSuccess: () => invalidate(projectId),
  });
}

export function useUpdateIncident(projectId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...changes }: { id: string } & Record<string, unknown>) =>
      api.patch<{ incident: Incident }>(`/api/incidents/${id}`, changes),
    onSuccess: () => invalidate(projectId),
  });
}

export function useInspections(projectId: string) {
  return useQuery({
    queryKey: worksKeys.inspections(projectId),
    queryFn: () => api.get<{ inspections: Inspection[] }>(`/api/projects/${projectId}/inspections`),
    select: (data) => data.inspections,
  });
}

export function useUpdateInspection(projectId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...changes }: { id: string } & Record<string, unknown>) =>
      api.patch<{ inspection: Inspection }>(`/api/inspections/${id}`, changes),
    onSuccess: () => invalidate(projectId),
  });
}

export function useLicenses(projectId: string) {
  return useQuery({
    queryKey: worksKeys.licenses(projectId),
    queryFn: () => api.get<{ licenses: License[] }>(`/api/projects/${projectId}/licenses`),
    select: (data) => data.licenses,
  });
}
