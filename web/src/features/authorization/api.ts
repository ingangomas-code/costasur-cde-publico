import type {
  AuthorizationEvidenceInput,
  ConfirmAuthorizationInput,
  ProjectAuthorizationResponse,
} from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { metricsKeys } from "../metrics/api";
import { projectKeys } from "../projects/api";

/** Cuelga del detalle del expediente: se refresca con él. */
export const authorizationKey = (projectId: string) =>
  [...projectKeys.detail(projectId), "autorizacion"] as const;

export function useProjectAuthorization(projectId: string) {
  return useQuery({
    queryKey: authorizationKey(projectId),
    queryFn: () => api.get<ProjectAuthorizationResponse>(`/api/projects/${projectId}/autorizacion`),
  });
}

function useInvalidate(projectId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
      queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
      queryClient.invalidateQueries({ queryKey: metricsKeys.all }),
    ]);
}

/** El propietario confirma dentro del CDE: el expediente pasa a la fase siguiente. */
export function useConfirmAuthorization(projectId: string) {
  const invalidate = useInvalidate(projectId);
  return useMutation({
    mutationFn: (input: ConfirmAuthorizationInput) =>
      api.post<{ project: { id: string; phase: string } }>(
        `/api/projects/${projectId}/autorizacion/confirmar`,
        input,
      ),
    onSuccess: () => invalidate(),
  });
}

/** Quien cargó la carta o el correo tipifica su evidencia (la valida Revisión Técnica). */
export function useRegisterEvidence(projectId: string) {
  const invalidate = useInvalidate(projectId);
  return useMutation({
    mutationFn: (input: AuthorizationEvidenceInput) =>
      api.post<{ authorization: { id: string; sender_matches: boolean | null } }>(
        `/api/projects/${projectId}/autorizacion/evidencia`,
        input,
      ),
    onSuccess: () => invalidate(),
  });
}
