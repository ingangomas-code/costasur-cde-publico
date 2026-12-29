import type { Incident, UpdateIncidentInput } from "@cde/shared";
import { useState } from "react";
import type { IncidentAction } from "../../../features/control/actions";
import type { DetailMember } from "../../../features/control/projectDetail";
import { FormField, Select, Textarea } from "../../../ui";
import { ActionDialog } from "./ActionDialog";

const TITLES: Record<IncidentAction, string> = {
  assign: "Asignar incidencia",
  start: "Iniciar atención",
  resolve: "Resolver incidencia",
  close: "Cerrar incidencia",
};

interface IncidentDialogProps {
  pending: { incident: Incident; action: IncidentAction } | null;
  members: DetailMember[];
  busy: boolean;
  onClose: () => void;
  onConfirm: (changes: UpdateIncidentInput) => void;
}

/** Datos que exige cada acción: responsable para asignar, resolución para resolver. */
export function IncidentDialog({
  pending,
  members,
  busy,
  onClose,
  onConfirm,
}: IncidentDialogProps) {
  const [assignee, setAssignee] = useState("");
  const [resolution, setResolution] = useState("");
  const action = pending?.action;

  const reset = () => {
    setAssignee("");
    setResolution("");
  };
  const invalid =
    (action === "assign" && !assignee) || (action === "resolve" && !resolution.trim());

  const changes = (): UpdateIncidentInput => {
    if (action === "assign") return { assignedTo: assignee };
    if (action === "start") return { status: "in_progress" };
    if (action === "resolve") return { status: "resolved", resolution: resolution.trim() };
    return { status: "closed" };
  };

  return (
    <ActionDialog
      open={pending !== null}
      title={action ? TITLES[action] : ""}
      description={pending?.incident.title}
      confirmLabel={action ? TITLES[action] : "Confirmar"}
      busy={busy}
      invalid={invalid}
      onClose={() => {
        reset();
        onClose();
      }}
      onConfirm={() => {
        onConfirm(changes());
        reset();
      }}
    >
      {action === "assign" && (
        <FormField label="Responsable" required hint="Solo miembros activos del expediente.">
          <Select
            value={assignee}
            onChange={(event) => setAssignee(event.target.value)}
            placeholder="Selecciona a una persona"
            options={members.map((member) => ({
              value: member.user_id,
              label: `${member.display_name}${member.department_name ? ` · ${member.department_name}` : ""}`,
            }))}
          />
        </FormField>
      )}
      {action === "resolve" && (
        <FormField label="Resolución" required>
          <Textarea
            rows={3}
            value={resolution}
            onChange={(event) => setResolution(event.target.value)}
            placeholder="Qué se hizo para resolverla"
          />
        </FormField>
      )}
      {action === "start" && <p className="text-sm text-muted">La incidencia pasa a «En curso».</p>}
      {action === "close" && (
        <p className="text-sm text-muted">
          Una incidencia cerrada ya no admite cambios. La resolución registrada se conserva.
        </p>
      )}
    </ActionDialog>
  );
}
