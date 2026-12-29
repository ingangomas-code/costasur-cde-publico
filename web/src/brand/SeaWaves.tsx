import { cn } from "../ui/cn";

/** El mar de la marca: tres olas suaves con los azules de Costasur (decorativo). */
export function SeaWaves({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 1000 220"
      preserveAspectRatio="none"
      aria-hidden="true"
      className={cn("text-brand-blue", className)}
    >
      <path
        className="costasur-ola costasur-ola-lenta fill-current opacity-20"
        d="M-120 82c90-34 170-34 260 0s170 34 260 0 170-34 260 0 170 34 260 0 170-34 260 0v170H-120z"
      />
      <path
        className="costasur-ola fill-current opacity-25"
        d="M-200 124c100-30 180-30 280 0s180 30 280 0 180-30 280 0 180 30 280 0 180-30 280 0v130H-200z"
      />
      <path
        className="costasur-ola costasur-ola-retardo fill-current opacity-40"
        d="M-80 168c110-26 190-26 300 0s190 26 300 0 190-26 300 0 190 26 300 0v80H-80z"
      />
    </svg>
  );
}
