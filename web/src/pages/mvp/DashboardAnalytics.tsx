import type { PageProps } from "../../app/pages";
import { NormativeAnalyticsPanel } from "../../features/analytics/NormativeAnalyticsPanel";
import { ArquitecturaPanelView } from "../../features/indicators/ArquitecturaPanelView";
import { ControlObrasPanelView } from "../../features/indicators/ControlObrasPanelView";
import { useMetricsOverview } from "../../features/metrics/api";
import { DashboardView } from "../../features/portal/DashboardView";
import { useAllProjects } from "../../features/projects/api";

const ROLE_LABELS: Record<string, string> = {
  admin: "Administrador General",
  arquitecto: "Arquitecto",
  contratista: "Contratista",
  "revision-tecnica": "Arquitectura",
  "control-obras": "Control de Obras",
  legal: "Departamento Legal",
  electrica: "Ingeniería Eléctrica",
  hidrosanitaria: "Ingeniería Hidrosanitaria",
  paisajismo: "Paisajismo",
  mensura: "Mensura",
  seguridad: "Seguridad y Guardianes",
};

/**
 * Indicadores propios de cada departamento. El Administrador General es el jefe de todos: ve
 * los de Control de Obras y los de Arquitectura.
 */
function indicatorPanels(role: string) {
  if (role === "control-obras") return <ControlObrasPanelView />;
  if (role === "revision-tecnica") return <ArquitecturaPanelView />;
  if (role === "admin") {
    return (
      <>
        <ControlObrasPanelView />
        <ArquitecturaPanelView />
        <NormativeAnalyticsPanel />
      </>
    );
  }
  return undefined;
}

/** DashboardAnalytics del MVP: expedientes visibles para el rol (RLS decide qué ve cada uno). */
export default function DashboardAnalytics({ role = "" }: PageProps) {
  const projects = useAllProjects();
  const overview = useMetricsOverview();
  return (
    <DashboardView
      title={ROLE_LABELS[role] ?? role.replaceAll("-", " ")}
      description={
        role === "admin"
          ? "Indicadores de inspección (Control de Obras) y de revisión (Arquitectura), y estado general de los expedientes."
          : "Estado real de los expedientes asignados a este usuario o departamento."
      }
      projects={projects.data}
      loading={projects.isLoading}
      error={projects.error}
      onRetry={() => void projects.refetch()}
      overview={overview.data}
      overviewLoading={overview.isLoading}
      lead={indicatorPanels(role)}
    />
  );
}
