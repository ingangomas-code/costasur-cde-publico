import type { BoundaryLimitKind, BoundaryState, BoundaryStatus } from "@cde/shared";
import type { StatusTone } from "../../ui";

export const BOUNDARY_STATE: Record<
  BoundaryState,
  { label: string; tone: StatusTone; icon: string }
> = {
  solicitada: { label: "Mensura confirma el límite", tone: "info", icon: "straighten" },
  limite_confirmado: { label: "Falta la propuesta", tone: "warning", icon: "upload_file" },
  propuesta_sometida: { label: "En evaluación", tone: "info", icon: "rate_review" },
  evaluacion_anexa: { label: "Área anexa en el Directorio", tone: "warning", icon: "gavel" },
  confirmada: { label: "Confirmada por escrito", tone: "success", icon: "verified" },
  retirada: { label: "Retirada", tone: "neutral", icon: "undo" },
};

export const LIMIT_KIND: Record<BoundaryLimitKind, string> = {
  huella: "Huella de la vivienda",
  recuadro: "Recuadro que encierra la casa",
  linderos: "Linderos del solar",
};

export const EVALUATION_LABEL = {
  procede: "Procede",
  ajustes: "Requiere ajustes",
  area_anexa: "Evaluar área anexa",
} as const;

/** Sin nada en curso, ni historial, ni obligación, ni permiso para pedirla: no se muestra. */
export function showsBoundaryCard(status: BoundaryStatus) {
  return (
    status.required || Boolean(status.active) || status.history.length > 0 || status.can.request
  );
}

const MOMENT = new Intl.DateTimeFormat("es-DO", {
  dateStyle: "long",
  timeZone: "America/Santo_Domingo",
});
export const formatMoment = (iso: string) => MOMENT.format(new Date(iso));
