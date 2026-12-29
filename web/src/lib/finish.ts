import { useCallback, useSyncExternalStore } from "react";

/*
 * Acabado visual de la interfaz (ADR 0020): «solid» (Sólido, por defecto) o «glass» (Cristal).
 * Es una preferencia de cada persona en este navegador; solo cambia la presentación. El atributo
 * `data-finish` de <html> activa la capa de web/src/styles/glass.css.
 */
export type Finish = "solid" | "glass";

const KEY = "cde.finish";
const REDUCED_TRANSPARENCY = "(prefers-reduced-transparency: reduce)";

/** Lo que la persona eligió (aunque el equipo no pueda mostrarlo). */
export function readFinish(): Finish {
  try {
    return window.localStorage.getItem(KEY) === "glass" ? "glass" : "solid";
  } catch {
    return "solid";
  }
}

/**
 * ¿Puede este equipo mostrar el cristal? No, si el sistema pide reducir la transparencia, si el
 * navegador no desenfoca el fondo o si el equipo es modesto (2 núcleos o 2 GB o menos).
 */
export function glassAvailable(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.(REDUCED_TRANSPARENCY)?.matches) return false;
  const supports =
    typeof CSS !== "undefined" &&
    (CSS.supports?.("backdrop-filter", "blur(1px)") ||
      CSS.supports?.("-webkit-backdrop-filter", "blur(1px)"));
  if (!supports) return false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  if ((nav.hardwareConcurrency ?? 8) <= 2) return false;
  if ((nav.deviceMemory ?? 8) <= 2) return false;
  return true;
}

/** Acabado que se ve de verdad: el elegido, salvo que el equipo no pueda con el cristal. */
export function effectiveFinish(): Finish {
  return readFinish() === "glass" && glassAvailable() ? "glass" : "solid";
}

/** Escribe el atributo en <html>. Se llama antes del primer render para no parpadear. */
export function applyFinish() {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.finish = effectiveFinish();
}

const listeners = new Set<() => void>();

function notify() {
  applyFinish();
  listeners.forEach((listener) => listener());
}

export function setFinish(value: Finish) {
  try {
    window.localStorage.setItem(KEY, value);
  } catch {
    // Preferencia visual local no disponible: se aplica solo en esta visita.
  }
  notify();
}

/*
 * Se reaplica si cambia la elección en otra pestaña o si el sistema pide (o deja de pedir)
 * reducir la transparencia mientras la app está abierta.
 */
function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY) notify();
  };
  const media = typeof window !== "undefined" ? window.matchMedia?.(REDUCED_TRANSPARENCY) : null;
  window.addEventListener("storage", onStorage);
  media?.addEventListener?.("change", notify);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
    media?.removeEventListener?.("change", notify);
  };
}

/** Preferencia actual, si el equipo permite el cristal, y función para alternarla. */
export function useFinish() {
  const value = useSyncExternalStore(subscribe, readFinish, () => "solid" as Finish);
  const available = useSyncExternalStore(subscribe, glassAvailable, () => false);
  const toggle = useCallback(() => setFinish(value === "glass" ? "solid" : "glass"), [value]);
  return { value, available, toggle };
}
