import type { ContractorRequestInboxItem } from "@cde/shared";
import { useState } from "react";
import { approvalStartsWorks, type RequestAction } from "../../../features/control/actions";
import { REQUEST_TYPE_LABELS } from "../../../features/control/labels";
import { formatDate } from "../../../features/projects/labels";
import { FormField, Textarea } from "../../../ui";
import { ActionDialog } from "./ActionDialog";

const TITLES: Record<RequestAction, string> = {
  in_review: "Marcar en revisión",
  scheduled: "Programar inspección",
  approved: "Aprobar solicitud",
  rejected: "Rechazar solicitud",
};

function effect(request: ContractorRequestInboxItem, action: RequestAction): string {
  if (action === "scheduled") {
    return `Se crea una inspección programada para ${
      request.requested_date ? formatDate(request.requested_date) : "hoy"
    }, que podrás reprogramar en la ficha.`;
  }
  if (action === "approved" && approvalStartsWorks(request)) {
    return "Se emite la licencia de obra desde el Registro de Obra 01.05 (debe estar completo). El expediente pasará a obra activa y el contratista podrá registrar la bitácora.";
  }
  if (action === "rejected") return "El motivo queda en la solicitud y en la auditoría.";
  return "El cambio queda registrado en el expediente.";
}

interface ResolveRequestDialogProps {
  pending: { request: ContractorRequestInboxItem; action: RequestAction } | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: (comment: string) => void;
}

/** Confirma la resolución de una solicitud; el rechazo exige motivo. */
export function ResolveRequestDialog({
  pending,
  busy,
  onClose,
  onConfirm,
}: ResolveRequestDialogProps) {
  const [comment, setComment] = useState("");
  const action = pending?.action;
  const required = action === "rejected";

  const close = () => {
    setComment("");
    onClose();
  };

  return (
    <ActionDialog
      open={pending !== null}
      title={action ? TITLES[action] : ""}
      description={
        pending &&
        `${REQUEST_TYPE_LABELS[pending.request.request_type]} · ${pending.request.project_code}`
      }
      confirmLabel={action ? TITLES[action] : "Confirmar"}
      variant={required ? "danger" : action === "approved" ? "confirm" : "primary"}
      busy={busy}
      invalid={required && !comment.trim()}
      onClose={close}
      onConfirm={() => {
        onConfirm(comment.trim());
        setComment("");
      }}
    >
      {pending && action && <p className="text-sm text-muted">{effect(pending.request, action)}</p>}
      <FormField label={required ? "Motivo del rechazo" : "Comentario"} required={required}>
        <Textarea
          rows={3}
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          placeholder={required ? "Qué debe corregir el contratista" : "Opcional"}
        />
      </FormField>
    </ActionDialog>
  );
}
