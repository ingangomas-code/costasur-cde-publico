import type {
  ExecutiveAreas,
  ExecutiveAreasResponse,
  PermitStatus,
  ProjectPermitsResponse,
} from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { metricsKeys } from "../metrics/api";
import { projectKeys } from "../projects/api";

export const executiveAreasKey = (projectId: string) =>
  [...projectKeys.detail(projectId), "areas-ejecutivas"] as const;
export const permitsKey = (projectId: string) =>
  [...projectKeys.detail(projectId), "permisos"] as const;

export function useExecutiveAreas(projectId: string) {
  return useQuery({
    queryKey: executiveAreasKey(projectId),
    queryFn: () => api.get<ExecutiveAreasResponse>(`/api/projects/${projectId}/areas-ejecutivas`),
  });
}

/** Declarar puede cerrar la etapa o devolver el expediente a anteproyecto: se refresca todo. */
export function useDeclareExecutiveAreas(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { huella_m2: number; construccion_total_m2: number }) =>
      api.post<{ declared: ExecutiveAreas; phase: string }>(
        `/api/projects/${projectId}/areas-ejecutivas`,
        input,
      ),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
        queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: metricsKeys.all }),
      ]),
  });
}

export function usePermits(projectId: string) {
  return useQuery({
    queryKey: permitsKey(projectId),
    queryFn: () => api.get<ProjectPermitsResponse>(`/api/projects/${projectId}/permisos`),
  });
}

export function useSetPermit(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      key,
      ...input
    }: {
      key: string;
      status: Exclude<PermitStatus, "pendiente">;
      documentId?: string;
      note?: string;
    }) => api.patch<{ ok: true }>(`/api/projects/${projectId}/permisos/${key}`, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
  });
}
