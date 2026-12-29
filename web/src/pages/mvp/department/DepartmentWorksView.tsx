import type { Project } from "@cde/shared";
import type { DetailMember } from "../../../features/control/projectDetail";
import { phaseShort } from "../../../features/portal/labels";
import { hasWorksView } from "../../../features/review/departments";
import { EmptyState } from "../../../ui";
import { IncidentsReportTab } from "../control/IncidentsReportTab";
import { InspectionsPanel } from "../control/InspectionsPanel";
import { ReportIncidentForm } from "../control/ReportIncidentForm";

interface DepartmentWorksViewProps {
  project: Project;
  members: DetailMember[];
}

/**
 * Vista de obra de Mensura y Seguridad: inspecciones, incidencias y bitácora en consulta, y
 * reporte de incidentes (cualquier miembro interno puede reportar; solo Control los gestiona).
 */
export function DepartmentWorksView({ project, members }: DepartmentWorksViewProps) {
  if (!hasWorksView(project.phase)) {
    return (
      <section className="rounded-panel border border-line bg-surface">
        <EmptyState
          icon="construction"
          title="La obra aún no ha comenzado"
          description={`El expediente está en ${phaseShort(project.phase).toLowerCase()}. Inspecciones, incidencias y bitácora aparecen desde el inicio de obra.`}
        />
      </section>
    );
  }
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <InspectionsPanel projectId={project.id} phase={project.phase} members={members} />
        <ReportIncidentForm projectId={project.id} />
      </div>
      <section className="rounded-panel border border-line bg-surface p-6">
        <IncidentsReportTab projectId={project.id} members={members} />
      </section>
    </div>
  );
}
