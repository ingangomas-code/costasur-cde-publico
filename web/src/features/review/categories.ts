import type { DocumentCategory } from "@cde/shared";
import { CATEGORY_LABELS } from "../documents/labels";

/** Etiqueta, icono y formatos de cada categoría (panel «Planos y vistas» del MVP). */
const CATEGORY_META: Partial<Record<DocumentCategory, { label: string; icon: string }>> = {
  autorizacion: { label: "Carta de autorización", icon: "verified" },
  legal: { label: "Documentación legal", icon: "gavel" },
  anteproyecto: { label: "Anteproyecto general", icon: "description" },
  planta_conjunto: { label: "Planta de conjunto", icon: "grid_view" },
  planta_nivel: { label: "Plantas por nivel", icon: "layers" },
  elevaciones: { label: "Elevaciones", icon: "view_stream" },
  secciones: { label: "Secciones", icon: "vertical_split" },
  curvas_nivel: { label: "Curvas de nivel", icon: "terrain" },
  arquitectonico: { label: "Planos arquitectónicos", icon: "architecture" },
  estructural: { label: "Planos estructurales", icon: "foundation" },
  electrico: { label: "Planos eléctricos", icon: "bolt" },
  hidrosanitario: { label: "Planos hidrosanitarios", icon: "plumbing" },
  climatizacion: { label: "Climatización", icon: "ac_unit" },
  paisajismo: { label: "Paisajismo", icon: "park" },
  memoria_descriptiva: { label: "Memoria descriptiva", icon: "article" },
  anexos: { label: "Anexos", icon: "attachment" },
  inicio_obra: { label: "Inicio de obra", icon: "construction" },
  licencia: { label: "Licencia", icon: "workspace_premium" },
  inspeccion: { label: "Informe de inspección", icon: "fact_check" },
  reporte: { label: "Reporte", icon: "summarize" },
  fotografia: { label: "Fotografía", icon: "photo_camera" },
  cad: { label: "CAD", icon: "architecture" },
};

export function categoryInfo(category: DocumentCategory): { label: string; icon: string } {
  return CATEGORY_META[category] ?? { label: CATEGORY_LABELS[category], icon: "description" };
}

/** Agrupa documentos por categoría conservando el orden de aparición. */
export function groupByCategory<T extends { category: DocumentCategory }>(documents: T[]) {
  const groups = new Map<DocumentCategory, T[]>();
  for (const document of documents) {
    groups.set(document.category, [...(groups.get(document.category) ?? []), document]);
  }
  return [...groups.entries()];
}
