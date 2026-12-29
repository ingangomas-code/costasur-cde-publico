import { useState } from "react";
import {
  useAssignSupervisor,
  useProjectMembers,
  useProjectSupervisor,
} from "../../../features/calendar/api";
import { formatDateTime } from "../../../features/governance/labels";
import { useProjects } from "../../../features/projects/api";
import { errorMessage } from "../../../lib/api";
import { useSession } from "../../../lib/session";
import { Button, ErrorState, FormField, Select, SkeletonText, useToast } from "../../../ui";

/**
 * Supervisor principal por expediente: lo asigna Control de Obras del expediente (debe ser
 * Control de Obras activo y miembro); asignar uno nuevo revoca el anterior (queda el historial).
 */
export function ProjectSupervisorPanel() {
  const { hasRole } = useSession();
  const projects = useProjects();
  const [projectId, setProjectId] = useState("");
  const options = (projects.data ?? [])
    .filter((project) => project.phase !== "archivo")
    .map((project) => ({ value: project.id, label: `${project.project_code} · ${project.title}` }));

  return (
    <section className="rounded-panel border border-line bg-surface p-6">
      <p className="text-caption text-muted">Supervisor por expediente</p>
      <FormField label="Expediente" className="mt-4">
        <Select
          value={projectId}
          onChange={(event) => setProjectId(event.target.value)}
          placeholder={projects.isLoading ? "Cargando…" : "Seleccionar expediente"}
          options={options}
        />
      </FormField>
      {projectId && (
        <SupervisorDetail
          key={projectId}
          projectId={projectId}
          canAssign={hasRole("control_obras")}
        />
      )}
    </section>
  );
}

function SupervisorDetail({ projectId, canAssign }: { projectId: string; canAssign: boolean }) {
  const assignments = useProjectSupervisor(projectId);
  const members = useProjectMembers(canAssign ? projectId : null);
  const assign = useAssignSupervisor(projectId);
  const toast = useToast();
  const [supervisorId, setSupervisorId] = useState("");
  const active = assignments.data?.find((item) => item.status === "active");
  const candidates = (members.data ?? []).filter(
    (member) =>
      member.status === "active" &&
      member.membership_role === "control_obras" &&
      member.user_id !== active?.supervisor_id,
  );

  return (
    <div className="mt-4 space-y-3">
      {assignments.isLoading && <SkeletonText />}
      {assignments.error ? <ErrorState error={assignments.error} compact /> : null}
      {assignments.data && (
        <div className="rounded-panel bg-canvas-sunken p-4">
          <p className="text-caption text-muted">Supervisor vigente</p>
          <p className="mt-0.5 font-semibold text-ink">
            {active?.supervisor_name ?? "Sin supervisor asignado"}
          </p>
          {active && (
            <p className="mt-0.5 text-caption text-muted">
              Desde {formatDateTime(active.assigned_at)}
            </p>
          )}
          {assignments.data.length > 1 && (
            <p className="mt-2 text-caption text-muted">
              {assignments.data.length - 1} asignaciones anteriores en el historial
            </p>
          )}
        </div>
      )}
      {canAssign && candidates.length > 0 && (
        <div className="flex flex-col gap-2">
          <FormField label="Asignar supervisor">
            <Select
              value={supervisorId}
              onChange={(event) => setSupervisorId(event.target.value)}
              placeholder="Control de Obras del expediente"
              options={candidates.map((member) => ({
                value: member.user_id,
                label: member.display_name ?? member.email ?? "Miembro",
              }))}
            />
          </FormField>
          <Button
            size="sm"
            icon="engineering"
            disabled={!supervisorId}
            loading={assign.isPending}
            onClick={() =>
              assign.mutate(
                { supervisorId },
                {
                  onSuccess: () => {
                    setSupervisorId("");
                    toast.show({ tone: "success", title: "Supervisor asignado" });
                  },
                  onError: (reason) =>
                    toast.show({
                      tone: "error",
                      title: "No se pudo asignar",
                      description: errorMessage(reason),
                    }),
                },
              )
            }
          >
            Asignar
          </Button>
        </div>
      )}
    </div>
  );
}
