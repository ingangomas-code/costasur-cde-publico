import { cn } from "./cn";

/** Indicador de actividad pequeño para botones y celdas. */
export function Spinner({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent",
        className,
      )}
      style={{ width: size, height: size }}
    />
  );
}
