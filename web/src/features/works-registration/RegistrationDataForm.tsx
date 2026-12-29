import { WORK_TYPES, type WorkType, type WorksRegistrationStatus } from "@cde/shared";
import { useState, type FormEvent } from "react";
import { errorMessage } from "../../lib/api";
import { Button, FormField, Input, Select, Textarea, useToast } from "../../ui";
import { useSaveRegistration } from "./api";
import { formatDay, todayInSantoDomingo, validityLimit, WORK_TYPE_LABELS } from "./labels";

interface Props {
  projectId: string;
  status: WorksRegistrationStatus;
  canEdit: boolean;
}

function Fact({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="rounded-panel bg-canvas-sunken px-4 py-3">
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="mt-1 font-semibold break-words text-ink">{value ?? "Sin indicar"}</dd>
    </div>
  );
}

/** Datos de la obra y del contratista del 01.05. Quien no edita los ve como ficha. */
export function RegistrationDataForm({ projectId, status, canEdit }: Props) {
  const reg = status.registration;
  if (!canEdit) {
    return (
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <Fact
          label="Tipo de obra"
          value={WORK_TYPE_LABELS[reg?.work_type ?? status.default_work_type]}
        />
        <Fact
          label="Conclusión estimada"
          value={reg?.estimated_end_date ? formatDay(reg.estimated_end_date) : null}
        />
        <Fact label="RNC o cédula del contratista" value={reg?.contractor_tax_id ?? null} />
        <Fact label="Representante" value={reg?.contractor_representative ?? null} />
        <Fact label="Código en la plataforma de contratistas" value={reg?.platform_code ?? null} />
        {status.minor_works && (
          <div className="sm:col-span-2">
            <Fact label="Descripción de los trabajos" value={reg?.scope_description ?? null} />
          </div>
        )}
      </dl>
    );
  }
  // La clave reinicia el formulario cuando el servidor trae datos nuevos.
  return <EditableData key={reg?.updated_at ?? "nuevo"} projectId={projectId} status={status} />;
}

function EditableData({
  projectId,
  status,
}: {
  projectId: string;
  status: WorksRegistrationStatus;
}) {
  const reg = status.registration;
  const toast = useToast();
  const save = useSaveRegistration(projectId);
  const [workType, setWorkType] = useState<WorkType>(reg?.work_type ?? status.default_work_type);
  const [endDate, setEndDate] = useState(reg?.estimated_end_date ?? "");
  const [taxId, setTaxId] = useState(reg?.contractor_tax_id ?? "");
  const [representative, setRepresentative] = useState(reg?.contractor_representative ?? "");
  const [platformCode, setPlatformCode] = useState(reg?.platform_code ?? "");
  const [scope, setScope] = useState(reg?.scope_description ?? "");
  const accepted = Boolean(reg?.owner_accepted_at || reg?.contractor_accepted_at);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void save
      .mutateAsync({
        workType,
        estimatedEndDate: endDate || null,
        contractorTaxId: taxId || null,
        contractorRepresentative: representative || null,
        platformCode: platformCode || null,
        scopeDescription: status.minor_works ? scope || null : null,
      })
      .then(
        (next) =>
          toast.show({
            tone: "success",
            title: "Registro de Obra guardado",
            description:
              accepted && !next.registration?.owner_accepted_at
                ? "Los datos cambiaron: el propietario y el contratista deben aceptar de nuevo."
                : undefined,
          }),
        (error: unknown) =>
          toast.show({
            tone: "error",
            title: "No fue posible guardar el registro",
            description: errorMessage(error),
          }),
      );
  };

  return (
    <form onSubmit={submit} aria-label="Datos del Registro de Obra" className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Tipo de obra" required>
          <Select
            value={workType}
            onChange={(event) => setWorkType(event.target.value as WorkType)}
            options={WORK_TYPES.map((value) => ({ value, label: WORK_TYPE_LABELS[value] }))}
          />
        </FormField>
        <FormField label="Fecha estimada de conclusión" required>
          <Input
            type="date"
            min={todayInSantoDomingo()}
            value={endDate}
            onChange={(event) => setEndDate(event.target.value)}
          />
          {endDate > validityLimit(todayInSantoDomingo(), status.validity_months) && (
            <p className="text-xs text-warning">
              Pasa de la vigencia de la licencia ({status.validity_months} meses): hará falta una
              prórroga.
            </p>
          )}
        </FormField>
        <FormField label="RNC o cédula del contratista" required>
          <Input value={taxId} maxLength={40} onChange={(event) => setTaxId(event.target.value)} />
        </FormField>
        <FormField label="Representante del contratista" required>
          <Input
            value={representative}
            maxLength={160}
            onChange={(event) => setRepresentative(event.target.value)}
          />
        </FormField>
        <FormField
          label="Código en la plataforma de contratistas"
          required
          hint={
            status.platform_url
              ? undefined
              : "Costasur dará el enlace de su plataforma de contratistas."
          }
        >
          <Input
            value={platformCode}
            maxLength={80}
            onChange={(event) => setPlatformCode(event.target.value)}
          />
        </FormField>
        {status.platform_url && (
          <a
            href={status.platform_url}
            target="_blank"
            rel="noreferrer"
            className="self-end pb-2 text-sm font-medium text-accent-strong underline"
          >
            Abrir la plataforma de contratistas
          </a>
        )}
      </div>
      {status.minor_works && (
        <FormField
          label="Descripción detallada de los trabajos"
          required
          hint="Mantenimiento o reparación que no altera estructura, fachada, volumetría ni distribución (Manual §2.4). Control de Obras valida el alcance."
        >
          <Textarea
            rows={3}
            maxLength={4000}
            value={scope}
            onChange={(e) => setScope(e.target.value)}
          />
        </FormField>
      )}
      {accepted && (
        <p className="text-caption text-muted">
          Ya hay aceptaciones: si cambia algún dato, el propietario y el contratista deberán aceptar
          de nuevo.
        </p>
      )}
      <Button type="submit" variant="secondary" disabled={save.isPending}>
        {save.isPending ? "Guardando…" : "Guardar datos"}
      </Button>
    </form>
  );
}
