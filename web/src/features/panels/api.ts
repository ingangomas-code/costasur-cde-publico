import type { PanelSpecData, PanelSpecStatus } from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { projectKeys } from "../projects/api";

export const panelKey = (projectId: string) =>
  [...projectKeys.detail(projectId), "paneles"] as const;

export function usePanelSpec(projectId: string) {
  return useQuery({
    queryKey: panelKey(projectId),
    queryFn: () => api.get<PanelSpecStatus>(`/api/projects/${projectId}/paneles`),
  });
}

/** Someter puede cerrar los planos técnicos: se refresca todo el expediente. */
export function useSavePanelSpec(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { data: PanelSpecData; submit: boolean }) =>
      api.put<PanelSpecStatus>(`/api/projects/${projectId}/paneles`, input),
    onSuccess: (status, input) => {
      queryClient.setQueryData(panelKey(projectId), status);
      if (input.submit) {
        void queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
      }
    },
  });
}
