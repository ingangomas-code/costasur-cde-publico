import type {
  ProjectRequestStatus,
  ProjectRequestType,
  ProposalStatus,
  RequesterRole,
  SolicitudKey,
} from "@cde/shared";
import type { StatusTone } from "../../ui";

/** Cada opción del menú «+ Solicitudes»: qué es, quién decide y su icono. */
export const SOLICITUD_INFO: Record<
  SolicitudKey,
  { label: string; description: string; icon: string; decides: string }
> = {
  nueva_version: {
    label: "Cambiar un plano (nueva versión)",
    description:
      "Antes de la obra, un cambio es una nueva versión del plano en la revisión normal.",
    icon: "upload_file",
    decides: "Arquitectura",
  },
  modificacion: {
    label: "Modificación o ampliación con planos",
    description: "Abre una revisión de los planos nuevos. La obra sigue; en obra vale lo aprobado.",
    icon: "architecture",
    decides: "Arquitectura y las disciplinas",
  },
  propuesta: {
    label: "Proponer un cambio o ampliación",
    description:
      "Describa lo que quiere cambiar: llega directo a Arquitectura, sin planos todavía.",
    icon: "lightbulb",
    decides: "Arquitectura",
  },
  area_anexa: {
    label: "Área anexa",
    description: "Comprar o formalizar un área fuera del límite del título.",
    icon: "add_location_alt",
    decides: "Arquitectura y Mensura",
  },
  reunion: {
    label: "Reunión con un departamento",
    description: "Pida una reunión con Arquitectura o con Control de Obras.",
    icon: "groups",
    decides: "El departamento",
  },
  fuera_horario: {
    label: "Trabajo fuera de horario",
    description: "Sábados, domingos, feriados o de noche: la obra trabaja de lunes a viernes.",
    icon: "schedule",
    decides: "Control de Obras",
  },
  equipo_pesado: {
    label: "Equipo pesado o contenedor en la vía",
    description: "Grúa, camión de bombeo, contenedor o materiales que ocupan la vía.",
    icon: "local_shipping",
    decides: "Control de Obras",
  },
  prorroga: {
    label: "Prórroga de la licencia",
    description: "Más tiempo para terminar la obra, con un cronograma nuevo.",
    icon: "event_repeat",
    decides: "Directorio de Planificación",
  },
  inspeccion: {
    label: "Inspección de obra",
    description: "Topográfica, técnica o de vaciado de hormigón.",
    icon: "fact_check",
    decides: "Control de Obras",
  },
  otra: {
    label: "Otra solicitud",
    description: "Cualquier otra cosa que necesite de Costasur para esta obra.",
    icon: "edit_note",
    decides: "Control de Obras",
  },
};

export const GROUPS: { key: "cambios" | "permisos" | "coordinacion"; label: string }[] = [
  { key: "cambios", label: "Cambios al proyecto" },
  { key: "permisos", label: "Permisos de obra" },
  { key: "coordinacion", label: "Coordinación" },
];

/** Opciones que ya tienen su propia tarjeta en la ficha del expediente. */
export const EXISTING_FLOW: Partial<Record<SolicitudKey, string>> = {
  nueva_version:
    "En la ficha del expediente, cargue la nueva versión del plano en su documento: entra en la revisión normal.",
  area_anexa:
    "En la ficha del expediente, tarjeta «Límites del título y área anexa»: pida la validación y siga los cuatro pasos.",
  prorroga:
    "En la ficha del expediente, tarjeta «Vigencia y prórroga»: indique el nuevo plazo, el cronograma y la justificación.",
  inspeccion:
    "En la ficha del expediente, «Solicitar inspección»: elija el tipo y la fecha propuesta.",
};

export const REQUEST_TYPE_LABEL: Record<ProjectRequestType | "propuesta", string> = {
  fuera_horario: "Fuera de horario",
  equipo_pesado: "Equipo pesado",
  reunion: "Reunión",
  otra: "Otra solicitud",
  propuesta: "Propuesta de cambio",
};

export const ROLE_LABEL: Record<RequesterRole, string> = {
  propietario: "Propietario",
  arquitecto: "Arquitecto",
  contratista: "Contratista",
};

export const DEPARTMENT_LABEL = {
  control_obras: "Control de Obras",
  arquitectura: "Arquitectura",
} as const;

export const STATUS_BADGE: Record<
  ProjectRequestStatus | ProposalStatus,
  { label: string; tone: StatusTone }
> = {
  enviada: { label: "Enviada", tone: "info" },
  aprobada: { label: "Aprobada", tone: "success" },
  aceptada: { label: "Aceptada", tone: "success" },
  rechazada: { label: "Rechazada", tone: "danger" },
  cancelada: { label: "Cancelada", tone: "neutral" },
  retirada: { label: "Retirada", tone: "neutral" },
};
