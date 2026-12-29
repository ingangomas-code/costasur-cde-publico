import { CostasurLogo } from "./CostasurLogo";

interface SplashProps {
  message?: string;
  /** fullscreen: pantalla completa (arranque); inline: dentro del área de contenido. */
  mode?: "fullscreen" | "inline";
}

/** Carga con la marca: trazo del domo-ave y olas desplazándose (estático con reduced-motion). */
export function Splash({ message = "Preparando el entorno…", mode = "fullscreen" }: SplashProps) {
  const height = mode === "fullscreen" ? 132 : 96;
  return (
    <div
      role="status"
      aria-live="polite"
      className={
        mode === "fullscreen"
          ? "grid min-h-dvh place-items-center bg-canvas px-6"
          : "grid min-h-[50vh] place-items-center px-6"
      }
    >
      <div className="flex flex-col items-center gap-5">
        <CostasurLogo variant="vertical" animate="splash" height={height} />
        <div className="h-0.5 w-28 overflow-hidden rounded-full bg-line" aria-hidden>
          <div className="progress-indeterminate h-full w-1/2 rounded-full bg-brand-blue" />
        </div>
        <p className="text-sm text-muted">{message}</p>
      </div>
    </div>
  );
}
