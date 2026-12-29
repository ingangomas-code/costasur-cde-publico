import type {
  BoardAgendaResponse,
  BoardDecision,
  BoardStatusResponse,
  CommitteeRecommendation,
} from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { metricsKeys } from "../metrics/api";
import { projectKeys } from "../projects/api";

export const boardKey = (projectId: string) =>
  [...projectKeys.detail(projectId), "comite"] as const;
export const boardAgendaKey = ["comite", "agenda"] as const;

export function useBoardStatus(projectId: string) {
  return useQuery({
    queryKey: boardKey(projectId),
    queryFn: () => api.get<BoardStatusResponse>(`/api/projects/${projectId}/comite`),
  });
}

export function useBoardAgenda() {
  return useQuery({
    queryKey: boardAgendaKey,
    queryFn: () => api.get<BoardAgendaResponse>("/api/comite/agenda"),
  });
}

/** Lo que cambia con una decisión: el expediente, su documento nuevo, la agenda y los paneles. */
function useInvalidate(projectId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
      queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
      queryClient.invalidateQueries({ queryKey: boardAgendaKey }),
      queryClient.invalidateQueries({ queryKey: metricsKeys.all }),
    ]);
}

export function useRecordRecommendation(projectId: string) {
  const invalidate = useInvalidate(projectId);
  return useMutation({
    mutationFn: (input: { recommendation: CommitteeRecommendation; comment?: string }) =>
      api.post<{ project: { phase: string } }>(
        `/api/projects/${projectId}/comite/recomendacion`,
        input,
      ),
    onSuccess: () => invalidate(),
  });
}

export function useRecordBoardDecision(projectId: string) {
  const invalidate = useInvalidate(projectId);
  return useMutation({
    mutationFn: (input: { decision: BoardDecision; comment?: string }) =>
      api.post<{ project: { phase: string } }>(
        `/api/projects/${projectId}/directorio/decision`,
        input,
      ),
    onSuccess: () => invalidate(),
  });
}
