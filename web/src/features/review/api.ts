import type { Review } from "@cde/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { metricsKeys } from "../metrics/api";
import { projectKeys } from "../projects/api";
import { propertyKeys } from "../properties/api";

/*
 * Revisión documental (Agente F). La decisión la registra ReviewDecisionPanel (centro
 * documental, agente H) con POST /api/projects/:id/reviews; aquí se leen los dictámenes y se
 * refresca todo lo que una decisión puede mover: fase y estado del expediente, documentos,
 * revisiones, bandejas y métricas.
 */

/** Dictámenes del expediente con revisor, departamento y documento (tipos de shared). */
export function useStageReviews(projectId: string, enabled = true) {
  return useQuery({
    queryKey: projectKeys.reviews(projectId),
    queryFn: () => api.get<{ reviews: Review[] }>(`/api/projects/${projectId}/reviews`),
    select: (data) => data.reviews,
    enabled,
  });
}

export function useRefreshAfterReview(projectId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
      queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
      queryClient.invalidateQueries({ queryKey: metricsKeys.all }),
      queryClient.invalidateQueries({ queryKey: propertyKeys.all }),
    ]);
}
