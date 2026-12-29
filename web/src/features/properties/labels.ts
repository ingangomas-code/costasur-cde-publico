import type { AdjacentTo, BuildStatus, PropertyType } from "@cde/shared";

/** Tenencia (Manual 2026, Formulario 01.01). */
export const PROPERTY_TYPE_LABELS: Record<PropertyType, string> = {
  solar: "Solar",
  punto_de_villa: "Punto de villa",
  apartamento: "Apartamento / condominio",
  townhouse: "Townhouse",
};

export const BUILD_STATUS_LABELS: Record<BuildStatus, string> = {
  solar: "Solar sin construir",
  villa: "Villa construida",
};

export const ADJACENT_TO_LABELS: Record<AdjacentTo, string> = {
  mar: "Frente de mar",
  golf: "Colinda con golf",
  lago: "Colinda con lago",
  ninguno: "Sin colindancia especial",
};
