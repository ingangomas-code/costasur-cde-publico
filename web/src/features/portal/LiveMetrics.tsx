import { Card, ErrorState, StatCard } from "../../ui";
import { useMetricsOverview } from "../metrics/api";

/**
 * Métricas en vivo de Control de Obras (AdminLiveMetrics del MVP): conteos de expedientes,
 * revisiones e inspecciones pendientes. El CDE inspecciona el cumplimiento normativo; no mide avance
 * de obra ni muestra nada financiero.
 */
export function LiveMetrics() {
  const metrics = useMetricsOverview();
  if (metrics.error) {
    return (
      <Card padding="none">
        <ErrorState error={metrics.error} compact onRetry={() => void metrics.refetch()} />
      </Card>
    );
  }
  const byStatus = metrics.data?.projects.byStatus ?? {};
  const loading = metrics.isLoading;
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard
        label="Expedientes"
        icon="folder_open"
        value={metrics.data?.projects.total ?? 0}
        loading={loading}
      />
      <StatCard
        label="Obras activas"
        icon="construction"
        accent="blue"
        value={byStatus.obra_activa ?? 0}
        loading={loading}
      />
      <StatCard
        label="En revisión"
        icon="rate_review"
        accent="warning"
        value={(byStatus.en_revision ?? 0) + (byStatus.pendiente_inspeccion ?? 0)}
        loading={loading}
      />
      <StatCard
        label="Inspecciones pendientes"
        icon="fact_check"
        accent="neutral"
        value={metrics.data?.inspections.pending ?? 0}
        loading={loading}
      />
    </div>
  );
}
