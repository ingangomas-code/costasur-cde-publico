import {
  DELIVERY_FORM_SECTIONS,
  type DeliveryFormData,
  type DeliveryFormField,
  type DeliveryFormResponse,
  type ProjectPhase,
} from "@cde/shared";
import { useState, type FormEvent } from "react";
import { errorMessage } from "../../lib/api";
import { Button, cn, ErrorState, Icon, SkeletonText, useToast } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { formatDate } from "../projects/labels";
import {
  useDeliveryForm,
  useDeliveryFormOwner,
  useImportForm0101,
  useLiveTakeoff,
  useSaveDeliveryForm,
  useSubmitDeliveryForm,
} from "./api";
import { TakeoffList, takeoffSummary } from "./TakeoffList";

/**
 * ¿Tiene este expediente Formulario de Entrega? Solo la vía mayor pasa por anteproyecto, y el
 * formulario existe desde que el anteproyecto empieza. Una sola regla para todas las pantallas.
 */
export function showsDeliveryForm(project: {
  procedure_track: string;
  phase: ProjectPhase;
}): boolean {
  return project.procedure_track === "mayor" && project.phase !== "autorizacion_inicial";
}

function Card({ children }: { children: React.ReactNode }) {
  return <section className="rounded-panel border border-line bg-surface p-6">{children}</section>;
}

function StatusChip({
  form,
  dirty = false,
}: {
  form: DeliveryFormResponse["form"];
  dirty?: boolean;
}) {
  if (dirty) {
    return (
      <span className="rounded-full bg-warning-soft px-3 py-1 text-xs font-semibold text-warning">
        Cambios sin guardar
      </span>
    );
  }
  if (form?.submitted_at) {
    return (
      <span className="rounded-full bg-success-soft px-3 py-1 text-xs font-semibold text-success">
        Sometido el {formatDate(form.submitted_at)}
      </span>
    );
  }
  return (
    <span className="rounded-full bg-canvas-sunken px-3 py-1 text-caption text-muted">
      {form ? "Borrador" : "Sin llenar"}
    </span>
  );
}

/**
 * Asistente del Formulario de Entrega (U2): el tramitador llena los datos técnicos y ve el
 * takeoff en vivo. Guardar no somete; someter exige que no falte ningún dato (G2) y deja
 * pasar los avisos (G1), que viajan al Comité y al Directorio.
 */
export function DeliveryFormAssistant({ projectId }: { projectId: string }) {
  const form = useDeliveryForm(projectId);
  if (form.isLoading) {
    return (
      <Card>
        <SkeletonText lines={4} />
      </Card>
    );
  }
  if (form.error || !form.data) {
    return (
      <Card>
        <ErrorState error={form.error} compact onRetry={() => void form.refetch()} />
      </Card>
    );
  }
  // La clave reinicia el formulario si otro guardado cambia los datos del servidor.
  return (
    <AssistantForm
      key={form.data.form?.updated_at ?? "nuevo"}
      projectId={projectId}
      saved={form.data}
    />
  );
}

function AssistantForm({ projectId, saved }: { projectId: string; saved: DeliveryFormResponse }) {
  const toast = useToast();
  const [data, setData] = useState<DeliveryFormData>(saved.form?.data ?? {});
  // Lista §5 del 01.01 leído: los documentos que el formulario no marca como entregados.
  const [pdfMissing, setPdfMissing] = useState<string[] | null>(null);
  const live = useLiveTakeoff(projectId, data);
  const save = useSaveDeliveryForm(projectId);
  const submit = useSubmitDeliveryForm(projectId);
  const importPdf = useImportForm0101(projectId);
  const owner = useDeliveryFormOwner(projectId);
  const ownerComplete = owner.data?.complete ?? false;
  const rows = live.data ?? saved.takeoff;
  const summary = takeoffSummary(rows);
  // Los datos del propietario (§2) también bloquean el sometimiento si faltan (G2).
  const missing = summary.missing + (ownerComplete ? 0 : 1);
  const dirty = JSON.stringify(data) !== JSON.stringify(saved.form?.data ?? {});

  const set = (key: DeliveryFormField, raw: string) =>
    setData((current) => ({ ...current, [key]: raw === "" ? null : Number(raw) }));

  // Solo se envía lo que cambió respecto a lo guardado (null borra un campo).
  const changes = () => {
    const before = saved.form?.data ?? {};
    return Object.fromEntries(
      Object.entries(data).filter(([key, value]) => before[key as DeliveryFormField] !== value),
    ) as DeliveryFormData;
  };

  const onSave = (event: FormEvent) => {
    event.preventDefault();
    void save.mutateAsync(changes()).then(
      () => toast.show({ tone: "success", title: "Formulario guardado" }),
      (error: unknown) =>
        toast.show({
          tone: "error",
          title: "No fue posible guardar el formulario",
          description: errorMessage(error),
        }),
    );
  };

  // Propuesta leída del PDF 01.01 cargado: rellena la pantalla; el tramitador revisa y guarda.
  const onImport = () =>
    void importPdf.mutateAsync().then(
      (reading) => {
        if (reading.noFields || reading.read.length === 0) {
          toast.show({
            tone: "warning",
            title: "El PDF no trae datos que leer",
            description: "Puede estar escaneado o sin llenar: complete el formulario a mano.",
          });
          return;
        }
        setData((current) => ({ ...current, ...reading.data }));
        setPdfMissing(reading.missingDocuments);
        toast.show({
          tone: reading.missingDocuments.length ? "warning" : "success",
          title: `Se leyeron ${reading.read.length} datos del PDF`,
          description: `«${reading.document.title}» v${reading.document.version}. Revíselos y guarde.`,
        });
      },
      (error: unknown) =>
        toast.show({
          tone: "error",
          title: "No fue posible leer el PDF",
          description: errorMessage(error),
        }),
    );

  const onSubmit = async () => {
    try {
      if (dirty) await save.mutateAsync(changes());
      await submit.mutateAsync();
      toast.show({
        tone: summary.warnings ? "warning" : "success",
        title: "Formulario sometido",
        description: summary.warnings
          ? `${summary.warnings} aviso(s) fuera de norma: viajan al Comité y al Directorio, que deciden.`
          : "Cumple la normativa del sector.",
      });
    } catch (error) {
      toast.show({
        tone: "error",
        title: "No fue posible someter el formulario",
        description: errorMessage(error),
      });
    }
  };

  return (
    <Card>
      <SectionTitle
        eyebrow="Formulario de Entrega 01.01 · takeoff en vivo"
        title="Datos técnicos del anteproyecto"
        aside={<StatusChip form={saved.form} dirty={dirty} />}
      />
      <p className="mt-2 text-sm text-muted">
        Mientras escribe, el CDE compara cada dato con la normativa del sector. Fuera de norma avisa
        y le deja someter; solo bloquea lo que falta.
      </p>
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <form onSubmit={onSave} aria-label="Formulario de Entrega" className="space-y-6">
          {DELIVERY_FORM_SECTIONS.map((section) => (
            <fieldset key={section.title}>
              <legend className="text-caption text-muted">{section.title}</legend>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                {section.fields.map((field) => (
                  <label key={field.key} className="block text-sm">
                    <span className="text-ink">
                      {field.label}
                      {field.unit && <span className="text-muted"> ({field.unit})</span>}
                      {field.optional && <span className="text-muted"> · opcional</span>}
                    </span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step={field.step}
                      value={data[field.key] ?? ""}
                      onChange={(event) => set(field.key, event.target.value)}
                      className="mt-1 w-full rounded-xl border border-line-strong bg-surface px-3 py-2 text-ink focus:border-brand-blue focus:outline-none"
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          {pdfMissing && pdfMissing.length > 0 && (
            <div
              role="status"
              className="rounded-xl border border-warning-line bg-warning-soft px-4 py-3 text-sm text-ink"
            >
              <p className="font-semibold">
                El 01.01 no marca como entregados{" "}
                {pdfMissing.length === 1 ? "1 documento" : `${pdfMissing.length} documentos`} de la
                lista §5:
              </p>
              <ul className="mt-1 list-disc pl-5">
                {pdfMissing.map((label) => (
                  <li key={label}>{label}</li>
                ))}
              </ul>
              <p className="mt-1 text-caption text-muted">
                Sin ellos el paquete está incompleto y Arquitectura no puede aprobar el
                anteproyecto.
              </p>
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="ghost" disabled={importPdf.isPending} onClick={onImport}>
              <Icon name="upload_file" size={18} />
              {importPdf.isPending ? "Leyendo…" : "Leer del PDF 01.01 cargado"}
            </Button>
            <Button type="submit" variant="secondary" disabled={!dirty || save.isPending}>
              {save.isPending ? "Guardando…" : "Guardar"}
            </Button>
            <Button
              type="button"
              disabled={missing > 0 || submit.isPending}
              onClick={() => void onSubmit()}
            >
              <Icon name="send" size={18} />
              {submit.isPending ? "Sometiendo…" : "Someter formulario"}
            </Button>
          </div>
          <p
            className={cn(
              "flex items-center gap-2 rounded-xl px-3 py-2 text-sm",
              ownerComplete ? "bg-success-soft text-success" : "bg-canvas-sunken text-muted",
            )}
          >
            <Icon name={ownerComplete ? "check_circle" : "person"} size={18} />
            {ownerComplete
              ? "Datos del propietario (§2): completos."
              : "Datos del propietario (§2): pendientes. Los llena el propietario desde su portal."}
          </p>
          {missing > 0 && (
            <p className="text-caption text-muted">
              Para someter {missing === 1 ? "falta 1 dato" : `faltan ${missing} datos`}.
            </p>
          )}
        </form>
        <aside className="lg:sticky lg:top-24 lg:self-start" aria-live="polite">
          <div className="rounded-panel bg-canvas-sunken p-4">
            <p className="text-sm font-semibold text-ink">
              Takeoff:{" "}
              <span className="text-success">
                {summary.ok} {summary.ok === 1 ? "cumple" : "cumplen"}
              </span>
              {" · "}
              <span className={cn(summary.warnings ? "text-warning" : "text-muted")}>
                {summary.warnings} {summary.warnings === 1 ? "aviso" : "avisos"}
              </span>
              {" · "}
              <span className={cn(summary.missing ? "text-danger" : "text-muted")}>
                {summary.missing} {summary.missing === 1 ? "falta" : "faltan"}
              </span>
            </p>
            <div className="mt-2">
              <TakeoffList rows={rows} label="Takeoff del formulario" />
            </div>
          </div>
        </aside>
      </div>
    </Card>
  );
}

/**
 * Resultado del formulario para quien no lo llena: Revisión Técnica (ficha de cumplimiento)
 * y el propietario. Muestra la foto del takeoff al someter, no el borrador.
 */
export function DeliveryFormSummaryCard({
  projectId,
  audience,
}: {
  projectId: string;
  audience: "revision" | "propietario";
}) {
  const form = useDeliveryForm(projectId);
  const submitted = form.data?.form?.submitted_at ? form.data.form.takeoff : null;
  return (
    <Card>
      <SectionTitle
        eyebrow={audience === "revision" ? "Ficha de cumplimiento" : "Formulario de Entrega"}
        title={
          audience === "revision" ? "Takeoff del Formulario de Entrega" : "Resultado del formulario"
        }
        aside={form.data && <StatusChip form={form.data.form} />}
      />
      <div className="mt-4">
        {form.isLoading ? (
          <SkeletonText lines={3} />
        ) : form.error ? (
          <ErrorState error={form.error} compact onRetry={() => void form.refetch()} />
        ) : submitted ? (
          <>
            <p className="mb-2 text-sm text-muted">
              {audience === "revision"
                ? "Los avisos no bloquean: la excepción la deciden el Comité y el Directorio."
                : "Lo que salió fuera de norma lo deciden el Comité y el Directorio de Costasur."}
            </p>
            <TakeoffList
              rows={submitted}
              label="Takeoff sometido"
              onlyIssues={audience === "propietario"}
            />
          </>
        ) : (
          <p className="text-sm text-muted">El formulario aún no se ha sometido.</p>
        )}
      </div>
    </Card>
  );
}
