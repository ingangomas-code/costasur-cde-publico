import type { Incident, UpdateIncidentInput } from "@cde/shared";
import { useState } from "react";
import type { IncidentAction } from "../../../features/control/actions";
import { useChangeIncident, useProjectIncidents } from "../../../features/control/api";
import { useCanManageWorks } from "../../../features/control/permissions";
import type { DetailMember } from "../../../features/control/projectDetail";
import { useNotify } from "../../../features/control/useNotify";
import { EmptyState, ErrorState, SkeletonText } from "../../../ui";
import { IncidentCard } from "./IncidentCard";
import { IncidentDialog } from "./IncidentDialog";
import { LogbookPanel } from "./LogbookPanel";

const SUCCESS: Record<IncidentAction, string> = {
  assign: "Incidencia asignada.",
  start: "Incidencia en curso.",
  resolve: "Incidencia resuelta.",
  close: "Incidencia cerrada.",
};

interface IncidentsReportTabProps {
  projectId: string;
  members: DetailMember[];
}

/** Pestaña «Reportes e Incidencias» de la ficha de Control de Obras del MVP. */
export function IncidentsReportTab({ projectId, members }: IncidentsReportTabProps) {
  const incidents = useProjectIncidents(projectId);
  const change = useChangeIncident(projectId);
  const canManage = useCanManageWorks();
  const notify = useNotify();
  const [pending, setPending] = useState<{ incident: Incident; action: IncidentAction } | null>(
    null,
  );

  const confirm = (changes: UpdateIncidentInput) => {
    if (!pending) return;
    const { incident, action } = pending;
    change.mutate(
      { id: incident.id, ...changes },
      {
        onSuccess: () => {
          notify.success(SUCCESS[action], incident.title);
          setPending(null);
        },
        onError: (error) => notify.error(error, "No fue posible actualizar la incidencia"),
      },
    );
  };

  return (
    <div className="space-y-8">
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-title text-ink">Incidencias reales</h2>
            <p className="mt-1 text-sm text-muted">
              Registros persistentes de seguridad, ejecución y control.
            </p>
          </div>
          {incidents.data && (
            <span className="rounded-full bg-danger-soft px-3 py-1.5 text-xs font-semibold text-danger">
              {incidents.data.length} registros
            </span>
          )}
        </div>
        {incidents.isLoading && <SkeletonText lines={3} />}
        {incidents.error ? (
          <ErrorState compact error={incidents.error} onRetry={() => void incidents.refetch()} />
        ) : null}
        {incidents.data?.length === 0 && (
          <EmptyState
            compact
            icon="health_and_safety"
            title="No hay incidencias registradas en este expediente."
          />
        )}
        {incidents.data?.map((incident) => (
          <IncidentCard
            key={incident.id}
            incident={incident}
            canManage={canManage}
            busy={change.isPending && change.variables?.id === incident.id}
            onAction={(action) => setPending({ incident, action })}
          />
        ))}
      </div>
      <LogbookPanel projectId={projectId} />
      <IncidentDialog
        pending={pending}
        members={members}
        busy={change.isPending}
        onClose={() => setPending(null)}
        onConfirm={confirm}
      />
    </div>
  );
}
