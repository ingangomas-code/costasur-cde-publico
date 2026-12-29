import type { Incident } from "@cde/shared";
import { incidentActions, type IncidentAction } from "../../../features/control/actions";
import {
  INCIDENT_SEVERITY_LABELS,
  INCIDENT_STATUS_LABELS,
  incidentTone,
} from "../../../features/control/labels";
import { formatDate } from "../../../features/projects/labels";
import { Button, StatusBadge } from "../../../ui";

const ACTION_LABELS: Record<IncidentAction, string> = {
  assign: "Asignar",
  start: "Iniciar",
  resolve: "Resolver",
  close: "Cerrar",
};

interface IncidentCardProps {
  incident: Incident;
  canManage: boolean;
  busy: boolean;
  onAction: (action: IncidentAction) => void;
}

/** Incidencia con severidad, responsable, resolución y acciones de Control de Obras. */
export function IncidentCard({ incident, canManage, busy, onAction }: IncidentCardProps) {
  const actions = canManage ? incidentActions(incident.status) : [];
  return (
    <article className="rounded-panel bg-canvas-sunken p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="font-semibold text-ink">{incident.title}</h3>
          <p className="mt-2 text-sm text-muted">{incident.description}</p>
        </div>
        <StatusBadge
          size="sm"
          tone={incidentTone(incident)}
          label={INCIDENT_STATUS_LABELS[incident.status]}
          className="shrink-0"
        />
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
        <Fact label="Severidad" value={INCIDENT_SEVERITY_LABELS[incident.severity]} />
        <Fact label="Reporta" value={incident.reporter_name ?? "—"} />
        <Fact label="Responsable" value={incident.assigned_to_name ?? "Sin asignar"} />
        <Fact label="Fecha" value={formatDate(incident.created_at)} />
      </dl>
      {incident.resolution && (
        <p className="mt-4 rounded-xl bg-success-soft p-3 text-sm text-success">
          <span className="font-semibold">Resolución: </span>
          {incident.resolution}
        </p>
      )}
      {actions.length > 0 && (
        <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-line pt-3">
          {actions.map((action) => (
            <Button
              key={action}
              size="sm"
              variant={action === "resolve" ? "primary" : "secondary"}
              disabled={busy}
              onClick={() => onAction(action)}
            >
              {ACTION_LABELS[action]}
            </Button>
          ))}
        </div>
      )}
    </article>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="font-semibold text-muted">{label}</dt>
      <dd className="mt-1 text-ink-soft">{value}</dd>
    </div>
  );
}
