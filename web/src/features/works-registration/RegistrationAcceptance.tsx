import type { WorksRegistrationStatus } from "@cde/shared";
import { errorMessage } from "../../lib/api";
import { Button, useToast } from "../../ui";
import { useAcceptRegistration } from "./api";
import { CheckRow } from "./CheckRow";
import { commitments, formatMoment, type RegistrationAudience } from "./labels";

interface Props {
  projectId: string;
  status: WorksRegistrationStatus;
  audience: RegistrationAudience;
  open: boolean;
}

/** Compromisos del 01.05 y la doble aceptación: propietario y contratista, cada uno la suya. */
export function RegistrationAcceptance({ projectId, status, audience, open }: Props) {
  const toast = useToast();
  const accept = useAcceptRegistration(projectId);
  const reg = status.registration;
  const dataReady = Boolean(
    reg?.estimated_end_date && reg.contractor_tax_id && reg.contractor_representative,
  );
  const mine =
    audience === "propietario"
      ? reg?.owner_accepted_at
      : audience === "contratista"
        ? reg?.contractor_accepted_at
        : undefined;
  const canAccept = open && (audience === "propietario" || audience === "contratista") && !mine;

  const onAccept = () =>
    void accept.mutateAsync(undefined).then(
      () => toast.show({ tone: "success", title: "Registro de Obra aceptado" }),
      (error: unknown) =>
        toast.show({
          tone: "error",
          title: "No fue posible aceptar el registro",
          description: errorMessage(error),
        }),
    );

  return (
    <div className="space-y-3">
      <ul
        className="list-disc space-y-1 pl-5 text-sm text-muted"
        aria-label="Compromisos del 01.05"
      >
        {commitments(status.validity_months).map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
      <ul className="divide-y divide-line" aria-label="Aceptaciones">
        <CheckRow
          done={Boolean(reg?.owner_accepted_at)}
          title="Aceptación del propietario"
          detail={
            reg?.owner_accepted_at
              ? `Aceptado el ${formatMoment(reg.owner_accepted_at)}`
              : "Pendiente"
          }
        />
        <CheckRow
          done={Boolean(reg?.contractor_accepted_at)}
          title="Aceptación del contratista"
          detail={
            reg?.contractor_accepted_at
              ? `Aceptado el ${formatMoment(reg.contractor_accepted_at)}`
              : "Pendiente"
          }
        />
      </ul>
      {canAccept && (
        <div className="space-y-2">
          {!dataReady && (
            <p className="text-caption text-muted">
              Primero se completan los datos de la obra y del contratista.
            </p>
          )}
          <Button onClick={onAccept} disabled={!dataReady || accept.isPending}>
            {accept.isPending ? "Aceptando…" : "Acepto el Registro de Obra"}
          </Button>
        </div>
      )}
    </div>
  );
}
