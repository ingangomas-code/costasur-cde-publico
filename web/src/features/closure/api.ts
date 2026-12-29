import type { ClosureStatus } from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { metricsKeys } from "../metrics/api";
import { projectKeys } from "../projects/api";

export const closureKey = (projectId: string) =>
  [...projectKeys.detail(projectId), "cierre"] as const;

export function useClosure(projectId: string) {
  return useQuery({
    queryKey: closureKey(projectId),
    queryFn: () => api.get<ClosureStatus>(`/api/projects/${projectId}/cierre`),
  });
}

/** Pedir y cerrar cambian la fase: se refresca todo el expediente. */
function usePhaseMutation<I>(projectId: string, request: (input: I) => Promise<ClosureStatus>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (status) => {
      queryClient.setQueryData(closureKey(projectId), status);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
        queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: metricsKeys.all }),
      ]);
    },
  });
}

export const useRequestClosure = (projectId: string) =>
  usePhaseMutation(projectId, () => api.post<ClosureStatus>(`/api/projects/${projectId}/cierre`));

/** [0084] Verificación de 11 puntos (borrador), firma del inspector y emisión del certificado. */
export function useSaveVerification(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      inspectedOn?: string;
      note?: string;
      items: { key: string; result: string | null; note?: string }[];
    }) => api.put<ClosureStatus>(`/api/projects/${projectId}/cierre/verificacion`, input),
    onSuccess: (status) => queryClient.setQueryData(closureKey(projectId), status),
  });
}

export const useSignVerification = (projectId: string) =>
  usePhaseMutation(projectId, () =>
    api.post<ClosureStatus>(`/api/projects/${projectId}/cierre/verificacion/firmar`),
  );

/** Emitir el certificado archiva el expediente (cambia la fase). */
export const useIssueCertificate = (projectId: string) =>
  usePhaseMutation(projectId, (note: string) =>
    api.post<ClosureStatus>(`/api/projects/${projectId}/cierre/certificado`, {
      note: note || undefined,
    }),
  );

export function useDebrisInspection(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { on: string; result: "conforme" | "no_conforme"; note?: string }) =>
      api.post<ClosureStatus>(`/api/projects/${projectId}/cierre/escombros`, input),
    onSuccess: (status) => queryClient.setQueryData(closureKey(projectId), status),
  });
}
