import type { ReactNode } from "react";
import { cn } from "./cn";
import { Icon } from "./Icon";
import { Skeleton } from "./Skeleton";

interface StatCardProps {
  label: string;
  value: ReactNode;
  icon: string;
  /** Nota bajo la cifra (p. ej. «según lo visible para tu rol»). */
  hint?: ReactNode;
  accent?: "brand" | "blue" | "warning" | "danger" | "neutral";
  loading?: boolean;
  className?: string;
}

const ACCENTS = {
  brand: "bg-accent-soft text-accent",
  blue: "bg-brand-blue-soft text-brand-blue-strong",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  neutral: "bg-neutral-soft text-neutral",
};

/** Indicador operativo (conteos de revisión e inspección; nunca cifras financieras). */
export function StatCard({
  label,
  value,
  icon,
  hint,
  accent = "brand",
  loading,
  className,
}: StatCardProps) {
  return (
    <div className={cn("rounded-panel bg-canvas-sunken p-4 md:p-5", className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-label text-muted">{label}</p>
        <span
          className={cn(
            "grid h-8 w-8 shrink-0 place-items-center rounded-full max-sm:hidden",
            ACCENTS[accent],
          )}
        >
          <Icon name={icon} size={18} />
        </span>
      </div>
      {loading ? (
        <Skeleton className="mt-2 h-8 w-20" />
      ) : (
        <p className="mt-1 font-title text-display text-ink tabular-nums">{value}</p>
      )}
      {hint && <p className="mt-1 text-caption text-muted">{hint}</p>}
    </div>
  );
}
