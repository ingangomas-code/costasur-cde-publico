import { createContext, useContext, useSyncExternalStore } from "react";

/**
 * Hueco de la TopBar donde el expediente abierto pone su título y su vuelta (ADR 0023): así el
 * visor de planos gana toda la altura de la hoja. Nulo fuera del Layout y en el teléfono, donde la
 * cabecera se dibuja en la propia página.
 */
export const TopBarSlotContext = createContext<HTMLElement | null>(null);

const DESKTOP = "(min-width: 768px)";

function subscribe(listener: () => void) {
  const media = window.matchMedia?.(DESKTOP);
  media?.addEventListener?.("change", listener);
  return () => media?.removeEventListener?.("change", listener);
}

export function useTopBarSlot(): HTMLElement | null {
  const slot = useContext(TopBarSlotContext);
  const desktop = useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(DESKTOP)?.matches ?? false,
    () => false,
  );
  return desktop ? slot : null;
}
