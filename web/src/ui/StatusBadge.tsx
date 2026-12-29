import { cn } from "./cn";
import { Icon } from "./Icon";

/**
 * Tonos semánticos (BRANDING.md): info = obra activa · warning = revisión o inspección pendiente ·
 * danger = crítica o paralizada · success = finalizada o aprobada · neutral = archivo, borrador.
 */
export type StatusTone = "info" | "warning" | "danger" | "success" | "neutral";

// `text` colorea el icono propio; `dot` es el punto de estado.
const TONES: Record<StatusTone, { text: string; dot: string }> = {
  info: { text: "text-info", dot: "bg-accent-blue" },
  warning: { text: "text-warning", dot: "bg-warning-strong" },
  danger: { text: "text-danger", dot: "bg-danger-mid" },
  success: { text: "text-success", dot: "bg-accent-mid" },
  neutral: { text: "text-neutral", dot: "bg-subtle" },
};

interface StatusBadgeProps {
  tone: StatusTone;
  label: string;
  /** Icono propio en lugar del punto (p. ej. «verified», «lock»). */
  icon?: string;
  size?: "sm" | "md";
  className?: string;
}

/**
 * Estado con punto de color (o icono propio) y texto, sin fondo (ADR 0020). El texto siempre
 * está: el color nunca informa solo.
 */
export function StatusBadge({ tone, label, icon, size = "md", className }: StatusBadgeProps) {
  const style = TONES[tone];
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 font-medium whitespace-nowrap",
        size === "sm" ? "h-5 text-caption" : "h-6 text-label",
        style.text,
        className,
      )}
    >
      {icon ? (
        <Icon name={icon} size={size === "sm" ? 14 : 16} />
      ) : (
        <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", style.dot)} />
      )}
      <span className="truncate text-ink-soft">{label}</span>
    </span>
  );
}
