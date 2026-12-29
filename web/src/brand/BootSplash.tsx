import { useEffect, useRef, useState, type PointerEvent } from "react";
import { MarkPaths } from "./MarkPaths";

/** Duración de la entrada: el autor la quiere visible unos 4 segundos. */
export const BOOT_SPLASH_MS = 4000;
const FADE_MS = 600;

const FONDOS = [
  "/brand/fondos/casa-de-campo-portada.webp",
  "/brand/fondos/casa-de-campo-cierre.webp",
];

/** Las pruebas automáticas (Playwright, Vitest) no esperan la entrada. */
function skipBootSplash(): boolean {
  if (import.meta.env.MODE === "test") return true;
  return typeof navigator !== "undefined" && navigator.webdriver === true;
}

/**
 * Pantalla de entrada al abrir el CDE: dos fotos de Casa de Campo que se funden con un zoom
 * lento y, encima, el isotipo en SVG flotando: el domo verde baja y se acomoda, las olas entran
 * meciéndose y al final todo queda fijo; detrás respira un aura leve. Debajo, la marca en texto.
 * El isotipo sigue al puntero y, al tocarlo, el aura destella; un clic fuera de él salta la
 * entrada. Con «reducir movimiento», todo queda quieto.
 */
export function BootSplash({ enabled = !skipBootSplash() }: { enabled?: boolean }) {
  const [phase, setPhase] = useState<"visible" | "leaving" | "gone">(() =>
    enabled ? "visible" : "gone",
  );
  const [bursts, setBursts] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (phase !== "visible") return;
    const timer = window.setTimeout(() => setPhase("leaving"), BOOT_SPLASH_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    if (phase !== "leaving") return;
    const timer = window.setTimeout(() => setPhase("gone"), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (phase === "gone") return null;

  // El isotipo se inclina hacia el puntero (variables CSS, sin volver a renderizar).
  function followPointer(event: PointerEvent<HTMLDivElement>) {
    const root = rootRef.current;
    if (!root) return;
    const x = event.clientX / window.innerWidth - 0.5;
    const y = event.clientY / window.innerHeight - 0.5;
    root.style.setProperty("--boot-rx", `${(-y * 10).toFixed(2)}deg`);
    root.style.setProperty("--boot-ry", `${(x * 12).toFixed(2)}deg`);
    root.style.setProperty("--boot-ax", `${(x * 28).toFixed(1)}px`);
    root.style.setProperty("--boot-ay", `${(y * 28).toFixed(1)}px`);
  }

  return (
    <div
      ref={rootRef}
      role="status"
      aria-live="polite"
      aria-label="Cargando Costasur CDE"
      className={`boot-splash ${phase === "leaving" ? "boot-splash-saliendo" : ""}`}
      onClick={() => setPhase("leaving")}
      onPointerMove={followPointer}
    >
      {FONDOS.map((src, index) => (
        <div
          key={src}
          aria-hidden
          className={`boot-splash-fondo boot-splash-fondo-${index + 1}`}
          style={{ backgroundImage: `url(${src})` }}
        />
      ))}
      <div aria-hidden className="boot-splash-velo" />

      <div className="boot-splash-contenido">
        <div
          className="boot-marca"
          onClick={(event) => {
            event.stopPropagation();
            setBursts((n) => n + 1);
          }}
        >
          <span aria-hidden className="boot-aura" />
          {bursts > 0 && <span key={bursts} aria-hidden className="boot-aura boot-aura-toque" />}
          <svg
            viewBox="0 0 240 240"
            role="img"
            aria-label="Costasur Casa de Campo"
            className="boot-isotipo"
          >
            <MarkPaths tone="color" animate="none" />
          </svg>
        </div>

        <p className="boot-nombre">COSTASUR</p>
        <p className="boot-lugar">CASA DE CAMPO</p>
        <span aria-hidden className="boot-separador" />
        <p className="boot-splash-titulo">Entorno común de datos</p>
        <div className="boot-splash-barra" aria-hidden>
          <div className="boot-splash-relleno" />
        </div>
      </div>

      <p className="boot-splash-pie">La Romana · República Dominicana</p>
    </div>
  );
}
