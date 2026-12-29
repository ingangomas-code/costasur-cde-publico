import type { License, LicenseStatus, ProjectPhase } from "@cde/shared";
import { useState } from "react";
import { licenseTransitions, worksOpen } from "../../../features/control/actions";
import { useChangeLicense, useProjectLicenses } from "../../../features/control/api";
import {
  LICENSE_ACTION_LABELS,
  LICENSE_STATUS_LABELS,
  LICENSE_TYPE_LABELS,
  licenseTone,
} from "../../../features/control/labels";
import { useCanManageWorks } from "../../../features/control/permissions";
import { useNotify } from "../../../features/control/useNotify";
import { SectionTitle } from "../../../features/portal/PageLayout";
import { formatDate } from "../../../features/projects/labels";
import { Button, EmptyState, ErrorState, SkeletonText, StatusBadge } from "../../../ui";
import { ActionDialog } from "./ActionDialog";
import { CreateLicenseForm } from "./CreateLicenseForm";

/** Licencias del expediente con sus transiciones (borrador → emitida → suspendida…). */
export function LicensesPanel({ projectId, phase }: { projectId: string; phase: ProjectPhase }) {
  const licenses = useProjectLicenses(projectId);
  const change = useChangeLicense(projectId);
  const canManage = useCanManageWorks();
  const notify = useNotify();
  const [pending, setPending] = useState<{ license: License; status: LicenseStatus } | null>(null);
  const [creating, setCreating] = useState(false);

  const confirm = () => {
    if (!pending) return;
    change.mutate(
      { id: pending.license.id, status: pending.status },
      {
        onSuccess: () => {
          notify.success(
            `Licencia ${LICENSE_STATUS_LABELS[pending.status].toLowerCase()}.`,
            pending.license.license_number,
          );
          setPending(null);
        },
        onError: (error) => notify.error(error, "No fue posible actualizar la licencia"),
      },
    );
  };

  return (
    <section className="rounded-panel border border-line bg-surface p-6">
      <SectionTitle
        eyebrow="Permisos de obra"
        title="Licencias"
        aside={
          canManage &&
          worksOpen(phase) && (
            <Button size="sm" variant="secondary" icon="add" onClick={() => setCreating(!creating)}>
              {creating ? "Cerrar" : "Nueva licencia"}
            </Button>
          )
        }
      />
      {creating && (
        <div className="mt-5 rounded-panel bg-canvas-sunken p-5">
          <CreateLicenseForm projectId={projectId} />
        </div>
      )}
      <div className="mt-5 space-y-3">
        {licenses.isLoading && <SkeletonText lines={2} />}
        {licenses.error ? (
          <ErrorState compact error={licenses.error} onRetry={() => void licenses.refetch()} />
        ) : null}
        {licenses.data?.length === 0 && (
          <EmptyState compact icon="workspace_premium" title="No hay licencias registradas." />
        )}
        {licenses.data?.map((license) => (
          <article key={license.id} className="rounded-panel bg-canvas-sunken p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-ink">{license.license_number}</p>
                <p className="mt-1 text-caption text-muted">
                  {LICENSE_TYPE_LABELS[license.license_type]} · emitida{" "}
                  {formatDate(license.issued_at)} · vence {formatDate(license.expires_at)}
                </p>
              </div>
              <StatusBadge
                size="sm"
                tone={licenseTone(license.status)}
                label={LICENSE_STATUS_LABELS[license.status]}
              />
            </div>
            {canManage && licenseTransitions(license.status).length > 0 && (
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                {licenseTransitions(license.status).map((status) => (
                  <Button
                    key={status}
                    size="sm"
                    variant={status === "issued" ? "primary" : "secondary"}
                    onClick={() => setPending({ license, status })}
                  >
                    {LICENSE_ACTION_LABELS[status]}
                  </Button>
                ))}
              </div>
            )}
          </article>
        ))}
      </div>
      <ActionDialog
        open={pending !== null}
        title={pending ? `${LICENSE_ACTION_LABELS[pending.status]} licencia` : ""}
        description={pending?.license.license_number}
        confirmLabel={pending ? LICENSE_ACTION_LABELS[pending.status] : "Confirmar"}
        variant={pending?.status === "revoked" ? "danger" : "primary"}
        busy={change.isPending}
        onClose={() => setPending(null)}
        onConfirm={confirm}
      >
        <p className="text-sm text-muted">
          {pending?.status === "revoked" || pending?.status === "expired"
            ? "Una licencia vencida o revocada ya no admite cambios."
            : "El cambio queda registrado en la auditoría del expediente."}
        </p>
      </ActionDialog>
    </section>
  );
}
