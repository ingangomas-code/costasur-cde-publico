import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * Expediente abierto en un portal, guardado en la dirección (`?expediente=<id>`): al recargar,
 * compartir el enlace o volver atrás con el navegador, se conserva el expediente.
 */
export function useSelectedProject(): [string | null, (id: string | null) => void] {
  const [params, setParams] = useSearchParams();
  const selected = params.get("expediente");
  const select = useCallback(
    (id: string | null) =>
      setParams((current) => {
        const next = new URLSearchParams(current);
        if (id) next.set("expediente", id);
        else next.delete("expediente");
        return next;
      }),
    [setParams],
  );
  return [selected, select];
}
