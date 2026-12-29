import type { Inspection, ProjectPhase, UpdateInspectionInput } from "@cde/shared";
import { useState } from "react";
import {
  inspectionActions,
  worksOpen,
  type InspectionAction,
} from "../../../features/control/actions";
import { useChangeInspection, useProjectInspections } from "../../../features/control/api";
import {
  formatDateTime,
  INSPECTION_STATUS_LABELS,
  INSPECTION_TYPE_LABELS,
  inspectionTone,
} from "../../../features/control/labels";
import { useCanManageWorks } from "../../../features/control/permissions";
import type { DetailMember } from "../../../features/control/projectDetail";
import { useNotify } from "../../../features/control/useNotify";
import { SectionTitle } from "../../../features/portal/PageLayout";
import { Button, EmptyState, ErrorState, SkeletonText, StatusBadge } from "../../../ui";
import { InspectionDialog } from "./InspectionDialog";
import { ScheduleInspectionForm } from "./ScheduleInspectionForm";

const ACTION_LABELS: Record<InspectionAction, string> = {
  schedule: "Programar",
  start: "Iniciar",
  complete: "Completar",
  cancel: "Cancelar",
};

interface InspectionsPanelProps {
  projectId: string;
  phase: ProjectPhase;
  members: DetailMember[];
}

/** Inspecciones del expediente: programar, iniciar y completar con hallazgos. */
export function InspectionsPanel({ projectId, phase, members }: InspectionsPanelProps) {
  const inspections = useProjectInspections(projectId);
  const change = useChangeInspection(projectId);
  const canManage = useCanManageWorks();
  const notify = useNotify();
  const [pending, setPending] = useState<{
    inspection: Inspection;
    action: InspectionAction;
  } | null>(null);

  const confirm = (changes: UpdateInspectionInput) => {
    if (!pending) return;
    change.mutate(
      { id: pending.inspection.id, ...changes },
      {
        onSuccess: () => {
          notify.success(
            `Inspección ${INSPECTION_STATUS_LABELS[changes.status ?? "scheduled"].toLowerCase()}.`,
          );
          setPending(null);
        },
        onError: (error) => notify.error(error, "No fue posible actualizar la inspección"),
      },
    );
  };

  return (
    <section className="rounded-panel border border-line bg-surface p-6">
      <SectionTitle
        eyebrow="Agenda del expediente"
        title="Inspecciones"
        aside={
          inspections.data && (
            <StatusBadge size="sm" tone="info" label={`${inspections.data.length} inspecciones`} />
          )
        }
      />
      {canManage && worksOpen(phase) && (
        <div className="mt-5 rounded-panel bg-canvas-sunken p-5">
          <ScheduleInspectionForm projectId={projectId} members={members} />
        </div>
      )}
      {canManage && !worksOpen(phase) && (
        <p className="mt-4 text-sm text-muted">
          Las inspecciones se programan desde el inicio de obra.
        </p>
      )}
      <div className="mt-5 space-y-3">
        {inspections.isLoading && <SkeletonText lines={3} />}
        {inspections.error ? (
          <ErrorState
            compact
            error={inspections.error}
            onRetry={() => void inspections.refetch()}
          />
        ) : null}
        {inspections.data?.length === 0 && (
          <EmptyState compact icon="event_busy" title="No hay inspecciones registradas todavía." />
        )}
        {inspections.data?.map((inspection) => (
          <InspectionRow
            key={inspection.id}
            inspection={inspection}
            actions={canManage ? inspectionActions(inspection.status) : []}
            busy={change.isPending && change.variables?.id === inspection.id}
            onAction={(action) => setPending({ inspection, action })}
          />
        ))}
      </div>
      <InspectionDialog
        pending={pending}
        busy={change.isPending}
        onClose={() => setPending(null)}
        onConfirm={confirm}
      />
    </section>
  );
}

function InspectionRow({
  inspection,
  actions,
  busy,
  onAction,
}: {
  inspection: Inspection;
  actions: InspectionAction[];
  busy: boolean;
  onAction: (action: InspectionAction) => void;
}) {
  return (
    <article className="rounded-panel border border-line p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-caption text-muted">
            Inspección {INSPECTION_TYPE_LABELS[inspection.inspection_type].toLowerCase()}
          </p>
          <p className="mt-1 text-sm text-ink">{formatDateTime(inspection.scheduled_at)}</p>
          <p className="mt-1 text-caption text-muted">
            {inspection.inspector_name ?? "Inspector por definir"}
            {inspection.request_id && " · ligada a una solicitud del contratista"}
          </p>
        </div>
        <StatusBadge
          size="sm"
          tone={inspectionTone(inspection.status)}
          label={INSPECTION_STATUS_LABELS[inspection.status]}
        />
      </div>
      {inspection.findings && (
        <p className="mt-3 rounded-xl bg-canvas-sunken p-3 text-sm text-ink-soft">
          <span className="font-semibold">Hallazgos: </span>
          {inspection.findings}
        </p>
      )}
      {actions.length > 0 && (
        <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-line pt-3">
          {actions.map((action) => (
            <Button
              key={action}
              size="sm"
              variant={
                action === "complete" ? "primary" : action === "cancel" ? "ghost" : "secondary"
              }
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
