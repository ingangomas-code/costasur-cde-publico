import type { PanelCheckResult, PanelSpecData, PanelSpecStatus, RoofType } from "@cde/shared";
import { useState, type FormEvent } from "react";
import { errorMessage } from "../../lib/api";
import {
  Button,
  ErrorState,
  FormField,
  Input,
  Select,
  SkeletonText,
  StatusBadge,
  useToast,
  type StatusTone,
} from "../../ui";
import { DocumentUploadButton } from "../documents";
import { SectionTitle } from "../portal/PageLayout";
import { usePanelSpec, useSavePanelSpec } from "./api";

const RESULT: Record<PanelCheckResult, { label: string; tone: StatusTone; icon: string }> = {
  cumple: { label: "Cumple", tone: "success", icon: "check_circle" },
  aviso: { label: "Aviso", tone: "warning", icon: "warning" },
  falta_dato: { label: "Falta dato", tone: "neutral", icon: "help" },
};

const UNITS: Partial<Record<keyof PanelSpecData, string>> = {
  separation_cm: " cm",
  parapet_cm: " cm",
  capacity_kwp: " kWp",
};

/** Lo declarado, legible: «Sí»/«No», el tipo de techo con mayúscula y las unidades. */
function shown(key: keyof PanelSpecData, value: string) {
  if (value === "true") return "Sí";
  if (value === "false") return "No";
  if (key === "roof_type") return value === "plano" ? "Plano" : "Inclinado";
  return `${value}${UNITS[key] ?? ""}`;
}

type BoolKey =
  | "same_slope"
  | "centered"
  | "reaches_eaves"
  | "black_with_frame"
  | "rails_protrude"
  | "wiring_hidden"
  | "hidden_by_parapet"
  | "aligned_continuous"
  | "equipment_hidden";

const SLOPED: { key: BoolKey; label: string }[] = [
  { key: "same_slope", label: "¿Misma inclinación que el techo?" },
  { key: "centered", label: "¿Centrados en el techo?" },
  { key: "reaches_eaves", label: "¿Llegan al borde de los aleros?" },
  { key: "black_with_frame", label: "¿Negros con marco perimetral uniforme?" },
  { key: "rails_protrude", label: "¿Los rieles sobresalen del panel?" },
  { key: "wiring_hidden", label: "¿Cableado y canalizaciones ocultos?" },
];
const FLAT: { key: BoolKey; label: string }[] = [
  { key: "hidden_by_parapet", label: "¿La inclinación queda oculta tras el antepecho?" },
  { key: "centered", label: "¿Centrados en el techo?" },
  { key: "aligned_continuous", label: "¿Rectangulares, continuos y alineados?" },
  { key: "rails_protrude", label: "¿Los rieles sobresalen?" },
  { key: "wiring_hidden", label: "¿Cableado y canalizaciones ocultos?" },
];

/**
 * Ficha de instalación de paneles (R4.2, Manual 2026 §X.2). Quien tramita la llena en planos
 * técnicos; fuera de norma avisa (G1) y un dato que falta impide someterla (G2). Electricidad y
 * Control de Obras la ven con su resultado.
 */
export function PanelSpecCard({ projectId }: { projectId: string }) {
  const query = usePanelSpec(projectId);
  const status = query.data;
  const warnings = status?.checks.filter((c) => c.result === "aviso").length ?? 0;
  return (
    <section
      className="rounded-panel border border-line bg-surface p-6"
      aria-label="Ficha de instalación de paneles"
    >
      <SectionTitle
        eyebrow="Paneles solares · Manual 2026 §X.2"
        title="Ficha de instalación"
        aside={
          status && (
            <StatusBadge
              size="sm"
              tone={status.submitted_at ? (warnings ? "warning" : "success") : "neutral"}
              label={
                status.submitted_at
                  ? warnings
                    ? `Sometida · ${warnings} ${warnings === 1 ? "aviso" : "avisos"}`
                    : "Sometida"
                  : "Sin someter"
              }
            />
          )
        }
      />
      <div className="mt-4 space-y-5">
        {query.isLoading ? (
          <SkeletonText lines={4} />
        ) : query.error || !status ? (
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        ) : (
          <>
            {status.can_edit && (
              <SpecForm
                key={status.submitted_at ?? "borrador"}
                projectId={projectId}
                status={status}
              />
            )}
            {status.can_edit && <ContractUpload projectId={projectId} />}
            <ul className="divide-y divide-line" aria-label="Criterios de instalación">
              {status.checks.map((check) => {
                const tone = RESULT[check.result];
                return (
                  <li
                    key={check.key}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                  >
                    <span className="min-w-0 text-ink">
                      {check.label}
                      <span className="block text-caption text-muted">
                        {check.value !== null
                          ? `Declarado: ${shown(check.key, check.value)}`
                          : "Sin dato"}
                        {check.limit && ` · pide ${check.limit}`}
                      </span>
                    </span>
                    <StatusBadge size="sm" tone={tone.tone} icon={tone.icon} label={tone.label} />
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

function SpecForm({ projectId, status }: { projectId: string; status: PanelSpecStatus }) {
  const toast = useToast();
  const save = useSavePanelSpec(projectId);
  const [data, setData] = useState<PanelSpecData>(status.data);
  const set = <K extends keyof PanelSpecData>(key: K, value: PanelSpecData[K]) =>
    setData((d) => ({ ...d, [key]: value }));
  const num = (key: "panel_count" | "capacity_kwp" | "separation_cm" | "parapet_cm") => (
    <Input
      type="number"
      inputMode="decimal"
      min={0}
      step="any"
      value={data[key] ?? ""}
      onChange={(e) => set(key, e.target.value === "" ? undefined : Number(e.target.value))}
    />
  );
  const yesNo = (key: BoolKey) => (
    <Select
      value={data[key] === undefined ? "" : data[key] ? "si" : "no"}
      placeholder="Sin indicar"
      onChange={(e) => set(key, e.target.value === "" ? undefined : e.target.value === "si")}
      options={[
        { value: "si", label: "Sí" },
        { value: "no", label: "No" },
      ]}
    />
  );
  const send = (submit: boolean) => (event?: FormEvent) => {
    event?.preventDefault();
    void save.mutateAsync({ data, submit }).then(
      () =>
        toast.show({
          tone: "success",
          title: submit ? "Ficha de paneles sometida" : "Ficha guardada",
        }),
      (error: unknown) =>
        toast.show({
          tone: "error",
          title: submit ? "No fue posible someter la ficha" : "No fue posible guardar",
          description: errorMessage(error),
        }),
    );
  };
  const roof = data.roof_type;
  const fields = roof === "plano" ? FLAT : roof === "inclinado" ? SLOPED : [];

  return (
    <form
      aria-label="Datos de la instalación de paneles"
      onSubmit={send(false)}
      className="space-y-4"
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField label="Tipo de techo" required>
          <Select
            value={roof ?? ""}
            placeholder="Elija"
            onChange={(e) =>
              set("roof_type", (e.target.value || undefined) as RoofType | undefined)
            }
            options={[
              { value: "inclinado", label: "Inclinado" },
              { value: "plano", label: "Plano" },
            ]}
          />
        </FormField>
        <FormField label="Cantidad de paneles" required>
          {num("panel_count")}
        </FormField>
        <FormField label="Capacidad (kWp)" required>
          {num("capacity_kwp")}
        </FormField>
        {roof === "inclinado" && (
          <FormField
            label="Separación panel–tejas (cm)"
            required
            hint={`Máximo ${status.separation_max_cm} cm`}
          >
            {num("separation_cm")}
          </FormField>
        )}
        {roof === "plano" && (
          <FormField
            label="Altura del antepecho (cm)"
            required
            hint={`Máximo ${status.parapet_max_cm} cm`}
          >
            {num("parapet_cm")}
          </FormField>
        )}
        {fields.map((f) => (
          <FormField key={f.key} label={f.label} required>
            {yesNo(f.key)}
          </FormField>
        ))}
        <FormField label="¿Inversor, baterías y cajas ocultos?" required>
          {yesNo("equipment_hidden")}
        </FormField>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="secondary" size="sm" disabled={save.isPending}>
          Guardar
        </Button>
        <Button type="button" size="sm" disabled={save.isPending} onClick={() => send(true)()}>
          Someter ficha
        </Button>
      </div>
    </form>
  );
}

/** El contrato de energía solar también lo pide la etapa (Manual §X.2): se sube desde aquí. */
function ContractUpload({ projectId }: { projectId: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel bg-canvas-sunken px-4 py-3">
      <p className="text-sm text-muted">
        La etapa también pide el contrato de energía solar con la distribuidora.
      </p>
      <DocumentUploadButton
        projectId={projectId}
        category="contrato_energia"
        fixedTitle="Contrato de energía solar"
        label="Subir contrato"
      />
    </div>
  );
}
