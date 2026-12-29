import { INCIDENT_SEVERITIES, type IncidentSeverity } from "@cde/shared";
import { useState, type FormEvent } from "react";
import { useReportProjectIncident } from "../../../features/control/api";
import { INCIDENT_SEVERITY_LABELS } from "../../../features/control/labels";
import { useNotify } from "../../../features/control/useNotify";
import { SectionTitle } from "../../../features/portal/PageLayout";
import { Button, FormField, Input, Select, Textarea } from "../../../ui";

const EMPTY = { title: "", description: "", severity: "medium" as IncidentSeverity };

/** «Reportar incidente»: cualquier miembro interno del expediente puede hacerlo. */
export function ReportIncidentForm({ projectId }: { projectId: string }) {
  const report = useReportProjectIncident(projectId);
  const notify = useNotify();
  const [form, setForm] = useState(EMPTY);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    report.mutate(
      { title: form.title.trim(), description: form.description.trim(), severity: form.severity },
      {
        onSuccess: () => {
          notify.success("Incidente registrado en el expediente.", form.title.trim());
          setForm(EMPTY);
        },
        onError: (error) => notify.error(error, "No fue posible registrar el incidente"),
      },
    );
  };

  return (
    <form onSubmit={submit} className="rounded-panel border border-line bg-surface p-6">
      <SectionTitle eyebrow="Trazabilidad" title="Reportar incidente" />
      <div className="mt-5 space-y-4">
        <FormField label="Título" required>
          <Input
            value={form.title}
            onChange={(event) => setForm({ ...form, title: event.target.value })}
            placeholder="Título del incidente"
            required
          />
        </FormField>
        <FormField label="Severidad">
          <Select
            value={form.severity}
            onChange={(event) =>
              setForm({ ...form, severity: event.target.value as IncidentSeverity })
            }
            options={INCIDENT_SEVERITIES.map((severity) => ({
              value: severity,
              label: INCIDENT_SEVERITY_LABELS[severity],
            }))}
          />
        </FormField>
        <FormField label="Descripción y hallazgos" required>
          <Textarea
            rows={4}
            value={form.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
            required
          />
        </FormField>
        <Button
          type="submit"
          variant="danger"
          loading={report.isPending}
          disabled={!form.title.trim() || !form.description.trim()}
        >
          Registrar incidente
        </Button>
      </div>
    </form>
  );
}
