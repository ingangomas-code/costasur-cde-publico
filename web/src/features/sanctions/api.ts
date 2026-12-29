import type { EnforcementAction, InfractionsResponse } from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { calendarKeys } from "../calendar/api";

export { useEnforcementActions } from "../calendar/api";

export const infractionsKey = ["kb", "infracciones"] as const;

/** Catálogo de las 38 infracciones (Manual 2026 §9) con las notas del CDE. */
export function useInfractionCatalog() {
  return useQuery({
    queryKey: infractionsKey,
    queryFn: () => api.get<InfractionsResponse>("/api/kb/infracciones"),
    staleTime: 60 * 60 * 1000,
  });
}

export function useIssueInfraction(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { code: string; recipientId: string; quantity?: number; note?: string }) =>
      api.post<{ action: EnforcementAction }>(`/api/projects/${projectId}/sanciones`, input),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: calendarKeys.enforcement(projectId) }),
  });
}

export function useSettleInfraction(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, note }: { id: string; note?: string }) =>
      api.post<{ action: EnforcementAction }>(`/api/sanciones/${id}/saldar`, { note }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: calendarKeys.enforcement(projectId) }),
  });
}
