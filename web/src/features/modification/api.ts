import type { MajorType, ModificationState } from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { metricsKeys } from "../metrics/api";
import { projectKeys } from "../projects/api";

export const modificationKey = (projectId: string) =>
  [...projectKeys.detail(projectId), "modificaciones"] as const;

export function useModifications(projectId: string, enabled = true) {
  return useQuery({
    queryKey: modificationKey(projectId),
    queryFn: () => api.get<ModificationState>(`/api/projects/${projectId}/modificaciones`),
    enabled,
  });
}

/**
 * ¿Hay una modificación abierta? (las pantallas de revisión y de planos dependen de esto).
 * Desde «planos aprobados, esperando inicio» y con la obra activa (0084).
 */
export function useModifying(projectId: string, phase: string): boolean {
  const query = useModifications(projectId, phase === "inicio_obra" || phase === "obra_activa");
  return Boolean(query.data?.open);
}

function useModificationMutation<I>(
  projectId: string,
  request: (input: I) => Promise<ModificationState>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (state) => {
      queryClient.setQueryData(modificationKey(projectId), state);
      // Cambian los permisos de carga y la etapa de revisión: se refresca el expediente.
      void queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
    },
  });
}

export const useOpenModification = (projectId: string) =>
  useModificationMutation(projectId, (reason: string) =>
    api.post<ModificationState>(`/api/projects/${projectId}/modificaciones`, { reason }),
  );

export const useWithdrawModification = (projectId: string) =>
  useModificationMutation(projectId, (id: string) =>
    api.post<ModificationState>(`/api/modificaciones/${id}/retirar`),
  );

export const useRejectModification = (projectId: string) =>
  useModificationMutation(projectId, ({ id, note }: { id: string; note: string }) =>
    api.post<ModificationState>(`/api/modificaciones/${id}/rechazar`, { note }),
  );

/** Mantenimiento → trámite mayor: el expediente vuelve a anteproyecto. */
export function useEscalateToMajor(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { projectType: MajorType; reason: string }) =>
      api.post<{ project: { phase: string } }>(`/api/projects/${projectId}/tramite-mayor`, input),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
        queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: metricsKeys.all }),
      ]),
  });
}
