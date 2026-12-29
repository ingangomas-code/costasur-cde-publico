import { useState, type FormEvent } from "react";
import { errorMessage } from "../../lib/api";
import { Button, FormField, IconButton, Input, Select, Textarea, useToast } from "../../ui";
import { useAddLogbookEntry, useCreateRequest, useReportIncident } from "../works/api";
import {
  emptyWorkflowForm,
  todayIso,
  validateWorkflowForm,
  type ContractorAction,
  type WorkflowFormErrors,
  type WorkflowFormState,
} from "./workflow";

const TITLES: Record<ContractorAction, string> = {
  inicio_obra: "Solicitar inicio de obra",
  inspeccion: "Solicitar inspección",
  bitacora: "Registrar visita en bitácora",
  incidencia: "Reportar incidencia",
};

const SUCCESS: Record<ContractorAction, string> = {
  inicio_obra: "Solicitud de inicio de obra enviada a Control de Obras.",
  inspeccion: "Solicitud de inspección enviada a Control de Obras.",
  bitacora: "Entrada de bitácora guardada en el expediente.",
  incidencia: "Incidencia reportada a Control de Obras.",
};

const REQUEST_TYPES = [
  { value: "inspeccion_tecnica", label: "Inspección técnica" },
  { value: "inspeccion_topografica", label: "Inspección topográfica" },
  { value: "vaciado_hormigon", label: "Vaciado de hormigón" },
];

const SEVERITIES = [
  { value: "low", label: "Baja" },
  { value: "medium", label: "Media" },
  { value: "high", label: "Alta" },
  { value: "critical", label: "Crítica" },
];

interface WorkflowFormProps {
  projectId: string;
  action: ContractorAction;
  onClose: () => void;
}

/** Formulario de la operación elegida (MVP: un formulario bajo los botones de flujo). */
export function WorkflowForm({ projectId, action, onClose }: WorkflowFormProps) {
  const toast = useToast();
  const [form, setForm] = useState<WorkflowFormState>(() => emptyWorkflowForm());
  const [errors, setErrors] = useState<WorkflowFormErrors>({});
  const createRequest = useCreateRequest(projectId);
  const addEntry = useAddLogbookEntry(projectId);
  const reportIncident = useReportIncident(projectId);
  const busy = createRequest.isPending || addEntry.isPending || reportIncident.isPending;

  const update = <K extends keyof WorkflowFormState>(key: K, value: WorkflowFormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const send = (): Promise<unknown> => {
    const description = form.description.trim() || undefined;
    if (action === "bitacora")
      return addEntry.mutateAsync({
        title: form.title.trim() || "Visita de obra",
        description: form.description.trim(),
        // Opcional: la API lo admite, pero el CDE no lo muestra como métrica.
        progressPercent: form.progress.trim() === "" ? undefined : Number(form.progress),
        entryDate: todayIso(),
        weather: form.weather.trim() || undefined,
      });
    if (action === "incidencia")
      return reportIncident.mutateAsync({
        title: form.title.trim(),
        description: form.description.trim(),
        severity: form.severity,
      });
    return createRequest.mutateAsync({
      requestType: action === "inicio_obra" ? "inicio_obra" : form.requestType,
      requestedDate: form.requestedDate || undefined,
      description,
    });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = validateWorkflowForm(action, form);
    setErrors(found);
    if (Object.keys(found).length) return;
    try {
      await send();
      toast.show({ tone: "success", title: SUCCESS[action] });
      onClose();
    } catch (error) {
      toast.show({
        tone: "error",
        title: "No fue posible registrar la operación",
        description: errorMessage(error),
      });
    }
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      className="mt-6 space-y-4 rounded-panel bg-canvas-sunken p-5"
      aria-label={TITLES[action]}
    >
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-ink">{TITLES[action]}</h3>
        <IconButton icon="close" label="Cerrar formulario" size="sm" onClick={onClose} />
      </div>

      {action === "inspeccion" && (
        <FormField label="Tipo de inspección" required>
          <Select
            value={form.requestType}
            onChange={(event) =>
              update("requestType", event.target.value as WorkflowFormState["requestType"])
            }
            options={REQUEST_TYPES}
          />
        </FormField>
      )}

      {(action === "bitacora" || action === "incidencia") && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <FormField label="Título" required={action === "incidencia"} error={errors.title}>
            <Input
              value={form.title}
              maxLength={200}
              onChange={(event) => update("title", event.target.value)}
              placeholder={action === "bitacora" ? "Ej. Vaciado de losa" : "Ej. Filtración en muro"}
            />
          </FormField>
          {action === "bitacora" ? (
            <FormField label="Avance estimado (%)" hint="Opcional" error={errors.progress}>
              <Input
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={form.progress}
                onChange={(event) => update("progress", event.target.value)}
              />
            </FormField>
          ) : (
            <FormField label="Severidad" required>
              <Select
                value={form.severity}
                onChange={(event) =>
                  update("severity", event.target.value as WorkflowFormState["severity"])
                }
                options={SEVERITIES}
              />
            </FormField>
          )}
        </div>
      )}

      {action === "bitacora" && (
        <FormField label="Clima" hint="Opcional">
          <Input
            value={form.weather}
            maxLength={120}
            onChange={(event) => update("weather", event.target.value)}
            placeholder="Ej. Soleado"
          />
        </FormField>
      )}

      {(action === "inicio_obra" || action === "inspeccion") && (
        <FormField label="Fecha solicitada" error={errors.requestedDate}>
          <Input
            type="date"
            min={todayIso()}
            value={form.requestedDate}
            onChange={(event) => update("requestedDate", event.target.value)}
          />
        </FormField>
      )}

      <FormField
        label="Descripción"
        required={action === "bitacora" || action === "incidencia"}
        error={errors.description}
      >
        <Textarea
          value={form.description}
          maxLength={4000}
          onChange={(event) => update("description", event.target.value)}
          placeholder="Describe el alcance, la ubicación o lo observado…"
        />
      </FormField>

      <div className="flex justify-end">
        <Button type="submit" loading={busy}>
          {busy ? "Guardando…" : "Enviar al expediente"}
        </Button>
      </div>
    </form>
  );
}
