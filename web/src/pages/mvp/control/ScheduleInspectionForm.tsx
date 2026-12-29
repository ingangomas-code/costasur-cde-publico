import { INSPECTION_TYPES, type InspectionType } from "@cde/shared";
import { useState, type FormEvent } from "react";
import { useScheduleInspection } from "../../../features/control/api";
import { localInputToIso } from "../../../features/control/dates";
import { INSPECTION_TYPE_LABELS } from "../../../features/control/labels";
import type { DetailMember } from "../../../features/control/projectDetail";
import { useNotify } from "../../../features/control/useNotify";
import { Button, FormField, Input, Select } from "../../../ui";

const EMPTY = { type: "control_obras" as InspectionType, date: "", inspector: "" };

/** Programar una inspección nueva (Control de Obras, desde el inicio de obra). */
export function ScheduleInspectionForm({
  projectId,
  members,
}: {
  projectId: string;
  members: DetailMember[];
}) {
  const schedule = useScheduleInspection(projectId);
  const notify = useNotify();
  const [form, setForm] = useState(EMPTY);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    schedule.mutate(
      {
        inspectionType: form.type,
        scheduledAt: form.date ? localInputToIso(form.date) : undefined,
        inspectorId: form.inspector || undefined,
      },
      {
        onSuccess: () => {
          notify.success(
            form.date ? "Inspección programada." : "Inspección registrada como solicitada.",
            `Inspección ${INSPECTION_TYPE_LABELS[form.type].toLowerCase()}`,
          );
          setForm(EMPTY);
        },
        onError: (error) => notify.error(error, "No fue posible programar la inspección"),
      },
    );
  };

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <FormField label="Tipo de inspección">
        <Select
          value={form.type}
          onChange={(event) => setForm({ ...form, type: event.target.value as InspectionType })}
          options={INSPECTION_TYPES.map((type) => ({
            value: type,
            label: INSPECTION_TYPE_LABELS[type],
          }))}
        />
      </FormField>
      <FormField label="Fecha y hora" hint="Sin fecha queda como solicitada.">
        <Input
          type="datetime-local"
          value={form.date}
          onChange={(event) => setForm({ ...form, date: event.target.value })}
        />
      </FormField>
      <FormField label="Inspector" className="sm:col-span-2">
        <Select
          value={form.inspector}
          onChange={(event) => setForm({ ...form, inspector: event.target.value })}
          placeholder="Sin asignar"
          options={members.map((member) => ({
            value: member.user_id,
            label: `${member.display_name}${member.department_name ? ` · ${member.department_name}` : ""}`,
          }))}
        />
      </FormField>
      <div className="sm:col-span-2">
        <Button type="submit" icon="event" loading={schedule.isPending}>
          Programar
        </Button>
      </div>
    </form>
  );
}
