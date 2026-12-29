import type {
  AnnotationStatus,
  AnnotationType,
  AnnotationVisibility,
  CdeState,
  DocumentCategory,
  ReviewDecision,
} from "@cde/shared";
import type { StatusTone } from "../../ui";

/** Estados ISO 19650 del contenedor de información (WIP → compartido → publicado → archivo). */
export const CDE_STATE: Record<CdeState, { label: string; tone: StatusTone; icon: string }> = {
  wip: { label: "En elaboración", tone: "neutral", icon: "edit_note" },
  shared: { label: "Compartido", tone: "info", icon: "group" },
  published: { label: "Publicado", tone: "success", icon: "verified" },
  archive: { label: "Archivado", tone: "neutral", icon: "inventory_2" },
};

export const CATEGORY_LABELS: Record<DocumentCategory, string> = {
  autorizacion: "Carta de autorización",
  legal: "Documento legal",
  anteproyecto: "Anteproyecto",
  planta_conjunto: "Planta de conjunto",
  planta_nivel: "Planta de nivel",
  elevaciones: "Elevaciones",
  secciones: "Secciones",
  curvas_nivel: "Curvas de nivel",
  anexos: "Anexos",
  arquitectonico: "Plano arquitectónico",
  estructural: "Plano estructural",
  electrico: "Plano eléctrico",
  hidrosanitario: "Plano hidrosanitario",
  climatizacion: "Climatización",
  paisajismo: "Paisajismo",
  memoria_descriptiva: "Memoria descriptiva",
  inicio_obra: "Inicio de obra",
  licencia: "Licencia",
  inspeccion: "Inspección",
  reporte: "Reporte",
  fotografia: "Fotografía",
  cad: "Archivo CAD",
  otro: "Otro",
  formulario_entrega: "Formulario de Entrega (01.01)",
  calculo_areas: "Plano de cálculo de áreas",
  planta_techos: "Planta de techos",
  materiales_fachada: "Materiales de fachada",
  perspectivas: "Perspectivas 3D",
  equipos_auxiliares: "Equipos auxiliares",
  contexto_colindantes: "Contexto y colindantes",
  carta_directorio: "Carta de aprobación del Directorio",
  permiso_institucional: "Permiso de institución",
  registro_obra: "Registro de Obra (01.05)",
  cronograma: "Cronograma de obra",
  comprobante_tasa: "Comprobante de la tasa de licencia",
  modelo_bim: "Modelo BIM (IFC)",
  contrato_energia: "Contrato de energía solar",
  levantamiento_limites: "Levantamiento de límites",
  acta_terminacion: "Acta de terminación",
  as_built: "Planos as built",
};

export const ANNOTATION_TYPES: Record<
  AnnotationType,
  { label: string; icon: string; /** «del comentario», «de la nota»… */ of: string }
> = {
  comment: { label: "Comentario", icon: "chat_bubble", of: "del comentario" },
  highlight: { label: "Resaltado", icon: "ink_highlighter", of: "del resaltado" },
  rectangle: { label: "Rectángulo", icon: "crop_square", of: "del rectángulo" },
  note: { label: "Nota", icon: "sticky_note_2", of: "de la nota" },
  marker: { label: "Marcador", icon: "location_on", of: "del marcador" },
};

export const ANNOTATION_VISIBILITY: Record<
  AnnotationVisibility,
  { label: string; hint: string; tone: StatusTone; icon: string }
> = {
  internal: {
    label: "Interna",
    hint: "Solo el equipo interno del expediente",
    tone: "neutral",
    icon: "lock",
  },
  project_members: {
    label: "Miembros",
    hint: "Miembros del expediente (sin el propietario)",
    tone: "info",
    icon: "group",
  },
  published: {
    label: "Publicada",
    hint: "Visible también para el propietario",
    tone: "success",
    icon: "public",
  },
};

export const ANNOTATION_STATUS: Record<
  AnnotationStatus,
  { label: string; tone: StatusTone; icon: string }
> = {
  open: { label: "Abierta", tone: "warning", icon: "radio_button_unchecked" },
  resolved: { label: "Resuelta", tone: "success", icon: "check_circle" },
  archived: { label: "Archivada", tone: "neutral", icon: "inventory_2" },
};

export const REVIEW_DECISION_LABELS: Record<
  ReviewDecision,
  { label: string; verb: string; tone: StatusTone; icon: string }
> = {
  aprobado: { label: "Aprobado", verb: "Aprobar", tone: "success", icon: "task_alt" },
  devuelto: { label: "Devuelto", verb: "Devolver", tone: "warning", icon: "undo" },
  rechazado: { label: "Rechazado", verb: "Rechazar", tone: "danger", icon: "block" },
  comentado: { label: "Comentado", verb: "Comentar", tone: "info", icon: "chat" },
};
