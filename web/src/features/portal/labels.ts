// Textos de estado y fase tal como los muestran las pantallas del MVP.

const STATUS_LABELS: Record<string, string> = {
  obra_activa: "Obra activa",
  en_revision: "En revisión",
  pendiente_inspeccion: "Pendiente de inspección",
  obra_autorizada: "Obra autorizada",
  aprobado: "Aprobada",
  critica: "Crítica",
  paralizada: "Paralizada",
  // Obra terminada: el cierre está pedido y se completa con Control de Obras.
  finalizada: "Obra terminada",
  archivada: "Archivada",
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status.replaceAll("_", " ");
}

/** Fases con los textos de las fichas de Control de Obras y Revisión Técnica. */
export const PHASE_SHORT: Record<string, string> = {
  autorizacion_inicial: "Autorización inicial",
  anteproyecto: "Anteproyecto",
  revision_tecnica: "Comité de Diseño",
  directorio: "Directorio",
  planos_tecnicos: "Planos técnicos",
  inicio_obra: "Inicio de obra",
  obra_activa: "Obra activa",
  cierre: "Cierre",
  archivo: "Archivo",
};

export function phaseShort(phase: string): string {
  return PHASE_SHORT[phase] ?? phase.replaceAll("_", " ");
}
