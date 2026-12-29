import { useState } from "react";
import {
  useCancelGovernanceRequest,
  useResolveGovernanceRequest,
  type GovernanceRequest,
} from "../../../features/governance/api";
import { REQUEST_TYPE_LABELS, roleLabel } from "../../../features/governance/labels";
import { requestTarget } from "../../../features/governance/requests";
import { errorMessage } from "../../../lib/api";
import { Button, FormField, Icon, Modal, Textarea, useToast } from "../../../ui";

export type Decision = "in_review" | "approved" | "rejected" | "cancel";

const COPY: Record<Decision, { title: string; confirm: string; success: string }> = {
  in_review: {
    title: "Pasar a revisión",
    confirm: "Marcar en revisión",
    success: "Solicitud en revisión",
  },
  approved: { title: "Aprobar solicitud", confirm: "Aprobar", success: "Solicitud aprobada" },
  rejected: { title: "Rechazar solicitud", confirm: "Rechazar", success: "Solicitud rechazada" },
  cancel: { title: "Retirar solicitud", confirm: "Retirar", success: "Solicitud retirada" },
};

const EFFECT: Record<GovernanceRequest["request_type"], string> = {
  new_user: "Se creará el perfil del nuevo usuario con el rol indicado.",
  role_assignment: "Se concederá el rol al usuario.",
  ownership_transfer:
    "Cambiará el titular del activo y la membresía «propietario» de sus expedientes abiertos.",
  intervention:
    "Queda atendida con su nota. La intervención la hace Gobernanza; el expediente no cambia por sí solo.",
};

interface RequestDecisionModalProps {
  target: { request: GovernanceRequest; decision: Decision } | null;
  onClose: () => void;
}

/** Confirma una decisión sobre una solicitud. El rechazo exige motivo (regla de la BD). */
export function RequestDecisionModal({ target, onClose }: RequestDecisionModalProps) {
  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={target ? COPY[target.decision].title : ""}
      description={
        target
          ? `${REQUEST_TYPE_LABELS[target.request.request_type]} · ${requestTarget(target.request)}`
          : undefined
      }
    >
      {target && (
        <DecisionBody
          key={`${target.request.id}-${target.decision}`}
          request={target.request}
          decision={target.decision}
          onDone={onClose}
        />
      )}
    </Modal>
  );
}

function DecisionBody({
  request,
  decision,
  onDone,
}: {
  request: GovernanceRequest;
  decision: Decision;
  onDone: () => void;
}) {
  const toast = useToast();
  const resolve = useResolveGovernanceRequest();
  const cancel = useCancelGovernanceRequest();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const noteRequired = decision === "rejected";
  const pending = resolve.isPending || cancel.isPending;

  const handlers = {
    onSuccess: () => {
      toast.show({ tone: "success", title: COPY[decision].success });
      onDone();
    },
    onError: (reason: unknown) => {
      const message = errorMessage(reason, "No se pudo registrar la decisión.");
      setError(message);
      toast.show({
        tone: "error",
        title: "La base de datos rechazó la decisión",
        description: message,
      });
    },
  };

  const confirm = () => {
    setError(null);
    if (noteRequired && !note.trim()) {
      setError("Indica el motivo del rechazo.");
      return;
    }
    if (decision === "cancel") cancel.mutate({ id: request.id, note }, handlers);
    else resolve.mutate({ id: request.id, status: decision, decisionNote: note }, handlers);
  };

  return (
    <div className="space-y-4">
      <dl className="grid gap-2 rounded-xl bg-canvas-sunken p-3 text-sm sm:grid-cols-2">
        <Detail label="Solicitada por" value={request.requested_by_name ?? "—"} />
        <Detail label="Rol solicitado" value={roleLabel(request.target_role)} />
        {request.property_code && <Detail label="Activo" value={request.property_code} />}
        {request.notes && <Detail label="Detalle" value={request.notes} wide />}
      </dl>
      {decision === "approved" && (
        <p className="rounded-xl bg-success-soft p-3 text-sm text-success">
          {EFFECT[request.request_type]} El cambio lo ejecuta la base de datos y queda auditado.
        </p>
      )}
      <FormField
        label={
          decision === "cancel"
            ? "Nota (opcional)"
            : noteRequired
              ? "Motivo del rechazo"
              : "Nota de la decisión (opcional)"
        }
        required={noteRequired}
        error={noteRequired && error === "Indica el motivo del rechazo." ? error : null}
      >
        <Textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} />
      </FormField>
      {error && error !== "Indica el motivo del rechazo." && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl bg-danger-soft p-3 text-sm text-danger"
        >
          <Icon name="error" size={18} className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <Button variant="ghost" onClick={onDone} disabled={pending}>
          Cancelar
        </Button>
        <Button
          variant={
            decision === "rejected" || decision === "cancel"
              ? "danger"
              : decision === "approved"
                ? "confirm"
                : "primary"
          }
          loading={pending}
          onClick={confirm}
        >
          {COPY[decision].confirm}
        </Button>
      </div>
    </div>
  );
}

function Detail({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="font-medium text-ink">{value}</dd>
    </div>
  );
}
