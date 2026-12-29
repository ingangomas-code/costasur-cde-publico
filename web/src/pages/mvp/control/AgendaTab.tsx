import type { ProjectPhase } from "@cde/shared";
import type { DetailMember } from "../../../features/control/projectDetail";
import { InspectionsPanel } from "./InspectionsPanel";
import { ReportIncidentForm } from "./ReportIncidentForm";
import { SupervisorPanel } from "./SupervisorPanel";

interface AgendaTabProps {
  projectId: string;
  phase: ProjectPhase;
  members: DetailMember[];
}

/**
 * Pestaña «Agenda y Supervisión»: supervisor, inspecciones y reporte de incidentes. Las visitas
 * del calendario nativo se gestionan en el Calendario (agente G).
 */
export function AgendaTab({ projectId, phase, members }: AgendaTabProps) {
  return (
    <div className="space-y-7">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <SupervisorPanel projectId={projectId} />
        <ReportIncidentForm projectId={projectId} />
      </div>
      <InspectionsPanel projectId={projectId} phase={phase} members={members} />
    </div>
  );
}
