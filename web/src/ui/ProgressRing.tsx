import { cn } from "./cn";

interface ProgressRingProps {
  /** 0–100. Acepta el string numérico que llega de Postgres. */
  value: number | string | null | undefined;
  /** Nombre accesible (p. ej. «Planos técnicos: 13 de 14»). */
  label: string;
  size?: number;
  tone?: "accent" | "info" | "warning" | "danger";
  className?: string;
}

const TONES = {
  accent: "stroke-accent-mid",
  info: "stroke-accent-blue",
  warning: "stroke-warning-strong",
  danger: "stroke-danger",
};

/** Anillo de avance compacto (ADR 0020), con role="progressbar". Nunca financiero. */
export function ProgressRing({
  value,
  label,
  size = 28,
  tone = "accent",
  className,
}: ProgressRingProps) {
  const numeric = Math.min(100, Math.max(0, Number(value ?? 0) || 0));
  const radius = 11;
  const length = 2 * Math.PI * radius;
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={numeric}
      className={cn("inline-block shrink-0", className)}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 28 28" width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx="14" cy="14" r={radius} fill="none" strokeWidth="3" className="stroke-line" />
        <circle
          cx="14"
          cy="14"
          r={radius}
          fill="none"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - numeric / 100)}
          className={cn("transition-[stroke-dashoffset] duration-500", TONES[tone])}
        />
      </svg>
    </span>
  );
}
