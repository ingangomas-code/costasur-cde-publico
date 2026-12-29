import { useState } from "react";
import { errorMessage } from "../../lib/api";
import { Button, Input, useToast } from "../../ui";
import { useDecideProposal, useDecideRequest } from "./api";

/**
 * Aprobar o rechazar una solicitud o una propuesta (Arquitectura o Control de Obras). Rechazar
 * exige un motivo; una reunión aprobada exige fecha y hora (queda en el calendario).
 */
export function DecisionControls({
  projectId,
  id,
  kind,
  isMeeting = false,
}: {
  projectId: string | null;
  id: string;
  kind: "solicitud" | "propuesta";
  isMeeting?: boolean;
}) {
  const toast = useToast();
  const decideRequest = useDecideRequest(projectId);
  const decideProposal = useDecideProposal(projectId);
  const [note, setNote] = useState("");
  const [when, setWhen] = useState("");
  const pending = decideRequest.isPending || decideProposal.isPending;

  const decide = (approve: boolean) => {
    const scheduledAt = isMeeting && approve && when ? new Date(when).toISOString() : undefined;
    const promise =
      kind === "propuesta"
        ? decideProposal.mutateAsync({ id, accept: approve, note })
        : decideRequest.mutateAsync({ id, approve, note, scheduledAt });
    void promise.then(
      () =>
        toast.show({
          tone: approve ? "success" : "info",
          title: approve
            ? kind === "propuesta"
              ? "Propuesta aceptada"
              : "Solicitud aprobada"
            : kind === "propuesta"
              ? "Propuesta rechazada"
              : "Solicitud rechazada",
        }),
      (error: unknown) =>
        toast.show({ tone: "error", title: "No fue posible", description: errorMessage(error) }),
    );
  };

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {isMeeting && (
        <Input
          type="datetime-local"
          aria-label="Fecha y hora de la reunión"
          value={when}
          onChange={(e) => setWhen(e.target.value)}
          className="w-auto"
        />
      )}
      <Input
        aria-label="Nota de la decisión"
        placeholder="Nota (obligatoria para rechazar)"
        value={note}
        maxLength={1000}
        onChange={(e) => setNote(e.target.value)}
        className="min-w-0 flex-1"
      />
      <Button size="sm" disabled={pending || (isMeeting && !when)} onClick={() => decide(true)}>
        {kind === "propuesta" ? "Aceptar" : "Aprobar"}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending || !note.trim()}
        onClick={() => decide(false)}
      >
        Rechazar
      </Button>
    </div>
  );
}
