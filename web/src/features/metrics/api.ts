import type { MetricsOverview, MetricsOverviewResponse } from "@cde/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";

export type { MetricsOverview };

export const metricsKeys = {
  all: ["metrics"] as const,
  overview: () => [...metricsKeys.all, "overview"] as const,
};

/**
 * GET /api/metrics/overview — conteos según lo visible: expedientes por fase y estado,
 * inspecciones, solicitudes e incidencias pendientes (nunca financiero ni avance de obra).
 */
export function useMetricsOverview() {
  return useQuery({
    queryKey: metricsKeys.overview(),
    queryFn: () => api.get<MetricsOverviewResponse>("/api/metrics/overview"),
    select: (data) => data.overview,
  });
}
