import { useId } from "react";
import { cn } from "./cn";

interface ProgressBarProps {
  /** 0–100. Acepta el string numérico que llega de Postgres. */
  value: number | string | null | undefined;
  label?: string;
  /** Muestra el porcentaje a la derecha de la etiqueta. */
  showValue?: boolean;
  tone?: "brand" | "info" | "warning" | "danger";
  size?: "sm" | "md";
  className?: string;
}

const TONES = {
  brand: "bg-accent-mid",
  info: "bg-accent-blue",
  warning: "bg-warning-strong",
  danger: "bg-danger",
};

/**
 * Barra accesible con role="progressbar" (subidas, requisitos, revisiones). Nunca financiera.
 * El CDE no mide avance de obra: cada pantalla pasa su propia `label`.
 */
export function ProgressBar({
  value,
  label = "Progreso",
  showValue = true,
  tone = "brand",
  size = "md",
  className,
}: ProgressBarProps) {
  const id = useId();
  const numeric = Math.min(100, Math.max(0, Number(value ?? 0) || 0));
  const text = `${numeric.toLocaleString("es-DO", { maximumFractionDigits: 1 })} %`;

  return (
    <div className={className}>
      {(label || showValue) && (
        <div className="mb-1.5 flex items-baseline justify-between gap-3 text-caption">
          {label && (
            <span id={id} className="text-muted">
              {label}
            </span>
          )}
          {showValue && <span className="font-medium text-ink tabular-nums">{text}</span>}
        </div>
      )}
      <div
        role="progressbar"
        aria-labelledby={label ? id : undefined}
        aria-label={label ? undefined : "Avance"}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={numeric}
        aria-valuetext={text}
        className={cn("overflow-hidden rounded-full bg-line", size === "sm" ? "h-1" : "h-1.5")}
      >
        <div
          className={cn("h-full rounded-full transition-[width] duration-500", TONES[tone])}
          style={{ width: `${numeric}%` }}
        />
      </div>
    </div>
  );
}
