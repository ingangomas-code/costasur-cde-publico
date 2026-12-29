import { LICENSE_TYPES, type LicenseType } from "@cde/shared";
import { useState, type FormEvent } from "react";
import { useCreateLicense } from "../../../features/control/api";
import { todayInSantoDomingo } from "../../../features/control/dates";
import { LICENSE_TYPE_LABELS } from "../../../features/control/labels";
import { useNotify } from "../../../features/control/useNotify";
import { Button, FormField, Input, Select } from "../../../ui";

// La licencia de inicio de obra sale del Registro de Obra 01.05 (R3.1), no de este formulario.
const MANUAL_TYPES = LICENSE_TYPES.filter((type) => type !== "inicio_obra");

const EMPTY = {
  type: "construccion" as LicenseType,
  number: "",
  status: "draft" as "draft" | "issued",
  expiresAt: "",
};

/** Alta de licencia (borrador o emitida) por Control de Obras. */
export function CreateLicenseForm({ projectId }: { projectId: string }) {
  const create = useCreateLicense(projectId);
  const notify = useNotify();
  const [form, setForm] = useState(EMPTY);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate(
      {
        licenseType: form.type,
        licenseNumber: form.number.trim(),
        status: form.status,
        expiresAt: form.expiresAt || undefined,
      },
      {
        onSuccess: () => {
          notify.success(
            form.status === "issued" ? "Licencia emitida." : "Licencia guardada en borrador.",
            form.number.trim(),
          );
          setForm(EMPTY);
        },
        onError: (error) => notify.error(error, "No fue posible registrar la licencia"),
      },
    );
  };

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <FormField label="Tipo">
        <Select
          value={form.type}
          onChange={(event) => setForm({ ...form, type: event.target.value as LicenseType })}
          options={MANUAL_TYPES.map((type) => ({ value: type, label: LICENSE_TYPE_LABELS[type] }))}
        />
      </FormField>
      <FormField label="Número de licencia" required>
        <Input
          value={form.number}
          onChange={(event) => setForm({ ...form, number: event.target.value })}
          placeholder="COSTASUR-LIC-0002"
          required
        />
      </FormField>
      <FormField label="Estado inicial">
        <Select
          value={form.status}
          onChange={(event) =>
            setForm({ ...form, status: event.target.value as "draft" | "issued" })
          }
          options={[
            { value: "draft", label: "Borrador" },
            { value: "issued", label: "Emitida" },
          ]}
        />
      </FormField>
      <FormField label="Vence">
        <Input
          type="date"
          min={todayInSantoDomingo()}
          value={form.expiresAt}
          onChange={(event) => setForm({ ...form, expiresAt: event.target.value })}
        />
      </FormField>
      <div className="sm:col-span-2">
        <Button
          type="submit"
          icon="workspace_premium"
          loading={create.isPending}
          disabled={!form.number.trim()}
        >
          Registrar licencia
        </Button>
      </div>
    </form>
  );
}
