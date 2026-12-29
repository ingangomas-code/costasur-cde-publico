import { errorMessage, isMissingEndpoint } from "../lib/api";
import { Button } from "./Button";
import { cn } from "./cn";
import { Icon } from "./Icon";

interface ErrorStateProps {
  error: unknown;
  title?: string;
  onRetry?: () => void;
  compact?: boolean;
  className?: string;
}

/**
 * Error de carga con reintento. Si la ruta aún no existe en la API (Ola 1 en paralelo),
 * lo dice con honestidad en vez de mostrar un fallo genérico.
 */
export function ErrorState({ error, title, onRetry, compact, className }: ErrorStateProps) {
  const pending = isMissingEndpoint(error);
  const heading = pending
    ? "Servicio en preparación"
    : (title ?? "No fue posible cargar la información");
  const detail = pending
    ? "Este servicio de la API todavía no está disponible en este entorno."
    : errorMessage(error);

  return (
    <div
      role={pending ? "status" : "alert"}
      className={cn(
        "flex flex-col items-center text-center",
        compact ? "gap-2 px-4 py-8" : "gap-3 px-6 py-14",
        className,
      )}
    >
      <span
        className={cn(
          "grid h-10 w-10 place-items-center rounded-panel",
          pending ? "bg-neutral-soft text-neutral" : "bg-danger-soft text-danger",
        )}
      >
        <Icon name={pending ? "construction" : "cloud_off"} size={22} />
      </span>
      <div className="max-w-md">
        <p className="text-heading text-ink">{heading}</p>
        <p className="mt-1 text-body text-muted">{detail}</p>
      </div>
      {onRetry && !pending && (
        <Button variant="secondary" size="sm" icon="refresh" onClick={onRetry}>
          Reintentar
        </Button>
      )}
    </div>
  );
}
