import { useMemo, type ReactNode } from "react";
import { cn, EChart } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { donutOption, type Slice } from "./charts";

/** Tarjeta de los paneles de indicadores. */
export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-panel border border-line bg-surface p-6", className)}>
      {children}
    </section>
  );
}

/** Cifra destacada con su etiqueta (texto en tinta; el color solo marca el estado). */
export function Figure({
  label,
  value,
  tone = "ink",
}: {
  label: string;
  value: ReactNode;
  tone?: "ink" | "danger" | "success";
}) {
  const color = { ink: "text-ink", danger: "text-danger", success: "text-success" }[tone];
  return (
    <div className="rounded-panel bg-canvas-sunken px-4 py-3">
      <p className="text-caption text-muted">{label}</p>
      <p className={cn("mt-0.5 font-title text-2xl font-semibold tracking-tight", color)}>
        {value}
      </p>
    </div>
  );
}

/** Tarjeta con un pastel en anillo: total en el centro, leyenda con nombre y nota opcional. */
export function DonutCard({
  eyebrow,
  title,
  slices,
  centerLabel,
  note,
  className,
}: {
  eyebrow: string;
  title: string;
  slices: Slice[];
  centerLabel: string;
  note?: ReactNode;
  className?: string;
}) {
  const option = useMemo(() => donutOption(slices, centerLabel), [slices, centerLabel]);
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  return (
    <Card className={className}>
      <SectionTitle eyebrow={eyebrow} title={title} />
      {total > 0 ? (
        <EChart
          className="mt-2"
          height={250}
          option={option}
          ariaLabel={`${title}: ${slices.map((s) => `${s.name} ${s.value}`).join(", ")}`}
        />
      ) : (
        <p className="mt-6 text-sm text-muted">Aún no hay datos.</p>
      )}
      {note && <p className="mt-2 text-caption text-muted">{note}</p>}
    </Card>
  );
}
