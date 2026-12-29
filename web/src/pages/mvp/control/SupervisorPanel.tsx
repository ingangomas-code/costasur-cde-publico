import { useState } from "react";
import {
  useAssignSupervisor,
  useControlSupervisors,
  useProjectSupervisor,
} from "../../../features/control/api";
import { useCanManageWorks } from "../../../features/control/permissions";
import { useNotify } from "../../../features/control/useNotify";
import { SectionTitle } from "../../../features/portal/PageLayout";
import { formatDate } from "../../../features/projects/labels";
import { Button, ErrorState, Select, SkeletonText } from "../../../ui";

/** Responsable del proyecto: supervisor de Control de Obras asignado al expediente. */
export function SupervisorPanel({ projectId }: { projectId: string }) {
  const canManage = useCanManageWorks();
  const assignment = useProjectSupervisor(projectId);
  const supervisors = useControlSupervisors(canManage);
  const assign = useAssignSupervisor(projectId);
  const notify = useNotify();
  const [selected, setSelected] = useState("");
  const options = (supervisors.data ?? []).filter(
    (supervisor) => supervisor.role_key === "control_obras",
  );

  const submit = () => {
    assign.mutate(
      { supervisorId: selected, notes: "Asignación realizada desde el expediente operativo." },
      {
        onSuccess: () => {
          notify.success("Supervisor principal asignado al proyecto.");
          setSelected("");
        },
        onError: (error) => notify.error(error, "No fue posible asignar el supervisor"),
      },
    );
  };

  return (
    <section className="rounded-panel border border-line bg-surface p-6">
      <SectionTitle eyebrow="Responsable del proyecto" title="Supervisor de Control de Obras" />
      <p className="mt-2 text-sm text-muted">
        La asignación específica se añade sin reemplazar la membresía departamental existente.
      </p>
      {assignment.isLoading && <SkeletonText lines={2} className="mt-4" />}
      {assignment.error ? <ErrorState compact error={assignment.error} /> : null}
      {assignment.isSuccess && (
        <div className="mt-5 rounded-panel bg-canvas-sunken p-4">
          <p className="text-caption text-muted">Asignación actual</p>
          <p className="mt-1 font-semibold text-ink">
            {assignment.data?.supervisor_name ?? "Sin supervisor asignado"}
          </p>
          {assignment.data && (
            <p className="mt-1 text-caption text-muted">
              Desde {formatDate(assignment.data.assigned_at)}
            </p>
          )}
        </div>
      )}
      {canManage && (
        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <div className="min-w-0 flex-1">
            <Select
              aria-label="Supervisor"
              value={selected}
              onChange={(event) => setSelected(event.target.value)}
              placeholder={
                supervisors.isLoading ? "Cargando supervisores…" : "Seleccionar supervisor"
              }
              options={options.map((supervisor) => ({
                value: supervisor.id,
                label: supervisor.display_name,
              }))}
            />
          </div>
          <Button disabled={!selected} loading={assign.isPending} onClick={submit}>
            Asignar
          </Button>
        </div>
      )}
    </section>
  );
}
