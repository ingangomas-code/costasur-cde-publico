import { StatusBadge, type StatusTone } from "../../ui";
import { Section } from "./Section";

const BRAND = [
  { token: "brand", hex: "#008729", name: "Verde Costasur", use: "Acción primaria, marca" },
  { token: "brand-blue", hex: "#0189D3", name: "Azul Costasur", use: "Agua, gráficos, foco" },
  { token: "ink", hex: "#0F172A", name: "Oscuro", use: "Barra superior, cabeceras" },
  { token: "ink-mono", hex: "#1A1A1A", name: "Negro técnico", use: "Planos y documentos B/N" },
];

const NEUTRALS = [
  { token: "canvas", hex: "#F8FAFC", name: "Fondo" },
  { token: "canvas-sunken", hex: "#F1F5F9", name: "Fondo hundido" },
  { token: "line", hex: "#E2E8F0", name: "Bordes" },
  { token: "muted", hex: "#64748B", name: "Texto secundario" },
  { token: "ink-soft", hex: "#1E293B", name: "Texto" },
];

const STATES: Array<{ tone: StatusTone; label: string; meaning: string }> = [
  { tone: "info", label: "Obra activa", meaning: "Azul: en ejecución" },
  { tone: "warning", label: "En revisión", meaning: "Ámbar: revisión o inspección" },
  { tone: "danger", label: "Paralizada", meaning: "Rojo: crítica o paralizada" },
  { tone: "success", label: "Aprobado", meaning: "Verde: aprobado o finalizado" },
  { tone: "neutral", label: "Archivado", meaning: "Gris: archivo o borrador" },
];

function Swatch({
  hex,
  name,
  token,
  use,
}: {
  hex: string;
  name: string;
  token: string;
  use?: string;
}) {
  return (
    <div className="overflow-hidden rounded-panel border border-line bg-surface">
      <div className="h-20 border-b border-line" style={{ background: hex }} />
      <div className="p-3">
        <p className="text-sm font-semibold text-ink">{name}</p>
        <p className="font-mono text-xs text-muted">
          {hex} · {token}
        </p>
        {use && <p className="mt-1 text-xs text-ink-soft">{use}</p>}
      </div>
    </div>
  );
}

export function ColorSection() {
  return (
    <Section
      id="color"
      title="Color"
      description="La marca (verde y azul) identifica a Costasur; los estados usan tonos semánticos siempre con icono y texto, para no confundir marca con estado."
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {BRAND.map((color) => (
          <Swatch key={color.token} {...color} />
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {NEUTRALS.map((color) => (
          <Swatch key={color.token} {...color} />
        ))}
      </div>
      <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {STATES.map((state) => (
          <li
            key={state.tone}
            className="flex flex-col items-start gap-2 rounded-panel border border-line bg-surface p-4"
          >
            <StatusBadge tone={state.tone} label={state.label} />
            <p className="text-xs text-muted">{state.meaning}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
