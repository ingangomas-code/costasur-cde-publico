import type {
  RegistrationCheck,
  WorksRegistrationInput,
  WorksRegistrationStatus,
} from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { metricsKeys } from "../metrics/api";
import { projectKeys } from "../projects/api";

export const registrationKey = (projectId: string) =>
  [...projectKeys.detail(projectId), "registro-obra"] as const;

const base = (projectId: string) => `/api/projects/${projectId}/registro-obra`;

export function useWorksRegistration(projectId: string) {
  return useQuery({
    queryKey: registrationKey(projectId),
    queryFn: () => api.get<WorksRegistrationStatus>(base(projectId)),
  });
}

/** Las respuestas traen el estado nuevo: se guarda en caché sin otra petición. */
function useRegistrationMutation<I>(
  projectId: string,
  request: (input: I) => Promise<WorksRegistrationStatus>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (status) => queryClient.setQueryData(registrationKey(projectId), status),
  });
}

export function useSaveRegistration(projectId: string) {
  return useRegistrationMutation(projectId, (input: WorksRegistrationInput) =>
    api.patch<WorksRegistrationStatus>(base(projectId), input),
  );
}

export function useAcceptRegistration(projectId: string) {
  return useRegistrationMutation(projectId, () =>
    api.post<WorksRegistrationStatus>(`${base(projectId)}/aceptar`),
  );
}

export function useRegistrationCheck(projectId: string) {
  return useRegistrationMutation(
    projectId,
    (input: { check: RegistrationCheck; on?: string; note?: string }) =>
      api.post<WorksRegistrationStatus>(`${base(projectId)}/comprobaciones`, input),
  );
}

/** Emitir la licencia abre la obra: se refresca todo el expediente. */
export function useIssueLicense(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api.post<{
        license: { id: string; license_number: string; expires_at: string };
        phase: string;
      }>(`${base(projectId)}/licencia`),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
        queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: metricsKeys.all }),
      ]),
  });
}
