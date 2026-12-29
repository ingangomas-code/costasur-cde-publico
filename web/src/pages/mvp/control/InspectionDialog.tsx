import type { Inspection, UpdateInspectionInput } from "@cde/shared";
import { useState } from "react";
import type { InspectionAction } from "../../../features/control/actions";
import { isoToLocalInput, localInputToIso } from "../../../features/control/dates";
import { INSPECTION_TYPE_LABELS } from "../../../features/control/labels";
import { FormField, Input, Textarea } from "../../../ui";
import { ActionDialog } from "./ActionDialog";

const TITLES: Record<InspectionAction, string> = {
  schedule: "Programar inspección",
  start: "Iniciar inspección",
  complete: "Completar inspección",
  cancel: "Cancelar inspección",
};

interface InspectionDialogProps {
  pending: { inspection: Inspection; action: InspectionAction } | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: (changes: UpdateInspectionInput) => void;
}

/** Programar exige fecha y completar exige hallazgos (app.update_inspection). */
export function InspectionDialog({ pending, busy, onClose, onConfirm }: InspectionDialogProps) {
  const action = pending?.action;
  const [date, setDate] = useState("");
  const [findings, setFindings] = useState("");
  const scheduled = pending?.inspection.scheduled_at;
  const dateValue = date || (scheduled ? isoToLocalInput(scheduled) : "");

  const reset = () => {
    setDate("");
    setFindings("");
  };
  const invalid =
    (action === "schedule" && !dateValue) || (action === "complete" && !findings.trim());

  const changes = (): UpdateInspectionInput => {
    if (action === "schedule")
      return { status: "scheduled", scheduledAt: localInputToIso(dateValue) };
    if (action === "start") return { status: "in_progress" };
    if (action === "complete") return { status: "completed", findings: findings.trim() };
    return { status: "cancelled" };
  };

  return (
    <ActionDialog
      open={pending !== null}
      title={action ? TITLES[action] : ""}
      description={
        pending && `Inspección ${INSPECTION_TYPE_LABELS[pending.inspection.inspection_type]}`
      }
      confirmLabel={action ? TITLES[action] : "Confirmar"}
      variant={action === "cancel" ? "danger" : "primary"}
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
      {action === "schedule" && (
        <FormField label="Fecha y hora (Santo Domingo)" required>
          <Input
            type="datetime-local"
            value={dateValue}
            onChange={(event) => setDate(event.target.value)}
          />
        </FormField>
      )}
      {action === "complete" && (
        <FormField
          label="Hallazgos"
          required
          hint="Completar la inspección completa también la solicitud del contratista ligada."
        >
          <Textarea
            rows={4}
            value={findings}
            onChange={(event) => setFindings(event.target.value)}
            placeholder="Qué se verificó y qué queda pendiente"
          />
        </FormField>
      )}
      {action === "start" && <p className="text-sm text-muted">La inspección pasa a «En curso».</p>}
      {action === "cancel" && (
        <p className="text-sm text-muted">Una inspección cancelada no se puede reabrir.</p>
      )}
    </ActionDialog>
  );
}
