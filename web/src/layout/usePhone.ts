import { useSyncExternalStore } from "react";

/** Mismo corte que `md` de Tailwind: por debajo, el menú lateral es un cajón cerrado. */
const PHONE = "(max-width: 47.99rem)";

function subscribe(listener: () => void) {
  const query = window.matchMedia?.(PHONE);
  query?.addEventListener?.("change", listener);
  return () => query?.removeEventListener?.("change", listener);
}

/**
 * ¿Ancho de teléfono? Para lo que debe existir una sola vez en la página (el selector de perfil),
 * donde ocultarlo con CSS dejaría dos controles con el mismo nombre.
 */
export function usePhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(PHONE)?.matches ?? false,
    () => false,
  );
}
