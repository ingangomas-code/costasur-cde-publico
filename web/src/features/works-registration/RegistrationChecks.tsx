import type { RegistrationCheck, WorksRegistrationStatus } from "@cde/shared";
import { useState } from "react";
import { errorMessage } from "../../lib/api";
import { Button, Input, useToast } from "../../ui";
import { useRegistrationCheck } from "./api";
import { CheckRow } from "./CheckRow";
import { formatDay, formatMoment, todayInSantoDomingo } from "./labels";

interface Props {
  projectId: string;
  status: WorksRegistrationStatus;
  canRecord: boolean;
}

const TOASTS: Record<RegistrationCheck, string> = {
  no_objecion: "No objeción registrada",
  reunion_sitio: "Reunión en sitio registrada",
  induccion: "Inducción registrada",
  alcance: "Alcance de mantenimiento validado",
};

/** Lo que verifica Control de Obras antes de la licencia. Los demás solo ven el estado. */
export function RegistrationChecks({ projectId, status, canRecord }: Props) {
  const reg = status.registration;
  return (
    <ul className="divide-y divide-line" aria-label="Comprobaciones de Control de Obras">
      <CheckRow
        done={Boolean(reg?.no_objection_at)}
        title="No objeción interna"
        detail={
          reg?.no_objection_at
            ? `Registrada el ${formatMoment(reg.no_objection_at)}${reg.no_objection_note ? ` · ${reg.no_objection_note}` : ""}`
            : "Sin deudas con Costasur ni objeciones de los departamentos."
        }
      >
        {canRecord && !reg?.no_objection_at && (
          <CheckForm projectId={projectId} check="no_objecion" label="No objeción interna" />
        )}
      </CheckRow>
      {status.minor_works ? (
        <CheckRow
          done={Boolean(reg?.scope_validated_at)}
          title="Alcance de mantenimiento validado"
          detail={
            reg?.scope_validated_at
              ? `Validado el ${formatMoment(reg.scope_validated_at)}`
              : "Control confirma que los trabajos no alteran estructura, fachada, volumetría ni distribución."
          }
        >
          {canRecord && !reg?.scope_validated_at && (
            <CheckForm
              projectId={projectId}
              check="alcance"
              label="Alcance de mantenimiento validado"
            />
          )}
        </CheckRow>
      ) : (
        <CheckRow
          done={Boolean(reg?.site_meeting_on)}
          title="Reunión de inicio en sitio"
          detail={reg?.site_meeting_on ? `Hecha el ${formatDay(reg.site_meeting_on)}` : "Pendiente"}
        >
          {canRecord && !reg?.site_meeting_on && (
            <CheckForm
              projectId={projectId}
              check="reunion_sitio"
              label="Reunión de inicio en sitio"
            />
          )}
        </CheckRow>
      )}
      {status.induction_required && (
        <CheckRow
          done={Boolean(reg?.induction_on)}
          title="Inducción del contratista nuevo"
          detail={
            reg?.induction_on
              ? `Hecha el ${formatDay(reg.induction_on)}`
              : "El contratista no tiene otra obra iniciada en Casa de Campo."
          }
        >
          {canRecord && !reg?.induction_on && (
            <CheckForm projectId={projectId} check="induccion" label="Inducción del contratista" />
          )}
        </CheckRow>
      )}
    </ul>
  );
}

function CheckForm({
  projectId,
  check,
  label,
}: {
  projectId: string;
  check: RegistrationCheck;
  label: string;
}) {
  const toast = useToast();
  const record = useRegistrationCheck(projectId);
  const today = todayInSantoDomingo();
  // Sin fecha: la no objeción (con nota opcional) y la validación del alcance.
  const undated = check === "no_objecion" || check === "alcance";
  const [value, setValue] = useState(undated ? "" : today);
  const valid = undated || (value !== "" && value <= today);

  return (
    <form
      aria-label={`Registrar: ${label}`}
      className="mt-2 flex flex-wrap items-end gap-2 pl-7"
      onSubmit={(event) => {
        event.preventDefault();
        void record
          .mutateAsync(undated ? { check, note: value || undefined } : { check, on: value })
          .then(
            () => toast.show({ tone: "success", title: TOASTS[check] }),
            (error: unknown) =>
              toast.show({
                tone: "error",
                title: "No fue posible registrarlo",
                description: errorMessage(error),
              }),
          );
      }}
    >
      {undated ? (
        <Input
          aria-label={`Nota (opcional): ${label}`}
          placeholder="Nota (opcional)"
          maxLength={500}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className="min-w-0 flex-1"
        />
      ) : (
        <Input
          type="date"
          aria-label={`Fecha: ${label}`}
          max={today}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      )}
      <Button type="submit" size="sm" disabled={!valid || record.isPending}>
        Registrar
      </Button>
    </form>
  );
}
