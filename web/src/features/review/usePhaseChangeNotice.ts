import type { ProjectPhase } from "@cde/shared";
import { useEffect, useRef } from "react";
import { phaseShort } from "../portal/labels";
import { useToast } from "../../ui";

/**
 * Avisa cuando la fase del expediente cambia mientras la ficha está abierta (p. ej. tras aprobar
 * la carta). La fase sale siempre de la API: el aviso solo refleja lo que la BD decidió.
 */
export function usePhaseChangeNotice(phase: ProjectPhase | undefined) {
  const toast = useToast();
  const previous = useRef(phase);

  useEffect(() => {
    if (phase && previous.current && previous.current !== phase) {
      toast.show({
        tone: "success",
        title: `El expediente pasó a ${phaseShort(phase)}`,
        description: `Antes: ${phaseShort(previous.current)}.`,
      });
    }
    previous.current = phase;
  }, [phase, toast]);
}
