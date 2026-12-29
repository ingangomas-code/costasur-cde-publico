import { Spinner } from "../../ui";

/** Marcador mientras llega un visor diferido o el archivo. */
export function ViewerLoading({ label }: { label: string }) {
  return (
    <div className="grid min-h-[320px] place-items-center rounded-panel border border-line bg-canvas-sunken text-sm text-muted">
      <span role="status" className="flex items-center gap-2">
        <Spinner />
        {label}
      </span>
    </div>
  );
}
