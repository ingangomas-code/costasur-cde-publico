import { useCallback, useRef, useState } from "react";

/**
 * Selección compartida entre un espacio de trabajo con visor (revisión, juego de planos) y el
 * centro documental de la misma página. «Ver» en el centro sobre un documento que el espacio ya
 * muestra lo selecciona allí y se desplaza hasta él, en vez de abrir un segundo visor del mismo
 * archivo (evaluación con planos reales: dos renderizados de un juego de 11 MB).
 */
export function useWorkspaceFocus<T extends HTMLElement = HTMLElement>() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const ref = useRef<T>(null);

  /** Selecciona el documento en el espacio y lo trae a la vista. Devuelve true (ya atendido). */
  const focus = useCallback((documentId: string) => {
    setSelectedId(documentId);
    requestAnimationFrame(() =>
      ref.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
    return true;
  }, []);

  return { selectedId, setSelectedId, ref, focus };
}
