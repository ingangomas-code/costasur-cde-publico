/*
 * Perfiles del asistente por rol (R5 ampliado, ADR 0013). El perfil lo decide el SERVIDOR con los
 * roles reales del usuario en la base (nunca la web). Un perfil externo solo puede tener
 * herramientas externas: lo comprueba profileTools() al cargar y lo vuelven a comprobar el motor
 * y las pruebas.
 */
import type { AiAssistantProfile } from "@cde/shared";
import { TOOLS } from "./assistant-tools.js";

export interface Profile extends AiAssistantProfile {
  /** Rol de proyecto con el que se calcula «lo que le toca». */
  role: string;
  tools: string[];
  /** Instrucciones propias del perfil (se suman a las comunes). */
  instructions: string;
}

const EXTERNAL_RULES = `No tienes información interna de Costasur: ni revisiones internas, ni el trabajo de los
departamentos, ni supervisión, ni datos de otras personas o de expedientes ajenos. Si te la piden,
di que no la tienes y que pueden consultar a Planificación y Diseño. Usa solo lo que devuelvan tus
herramientas; no inventes estados, fechas ni montos.`;

const INTERNAL_RULES = `Eres un asistente interno del personal de Costasur. Ayudas a priorizar, encontrar y explicar;
no decides ni firmas: dictámenes, inspecciones, sanciones y aprobaciones los registra la persona en
el CDE. Usa solo lo que devuelvan tus herramientas y la normativa citada (documento, sección,
página). Nunca pidas ni muestres datos personales de propietarios.`;

const PROFILES: Profile[] = [
  {
    key: "gobernanza",
    label: "Gobernanza",
    audience: "interno",
    role: "gobernanza",
    tools: [
      "supervision_departamentos",
      "analitica_normativa",
      "resumen_expediente",
      "propuestas_estatus",
      "buscar_normativa",
    ],
    instructions:
      "Apoyas a Gobernanza con la supervisión del CDE: atrasos por departamento, analítica y estado de expedientes.",
    suggestions: [
      "¿Qué departamento va más atrasado?",
      "Resume la analítica de sanciones y tiempos del Comité.",
      "¿Hay propuestas de cambio de estatus abiertas?",
    ],
  },
  {
    key: "administracion",
    label: "Administración General",
    audience: "interno",
    role: "admin_general",
    tools: [
      "supervision_departamentos",
      "analitica_normativa",
      "resumen_expediente",
      "propuestas_estatus",
      "buscar_normativa",
    ],
    instructions:
      "Apoyas a Administración General (también Directorio de Planificación) a supervisar el trabajo de los departamentos. Nunca hablas de datos personales de propietarios.",
    suggestions: [
      "¿Qué departamento va más atrasado y con cuántos pendientes?",
      "¿Cuántos días tarda el Directorio después del Comité?",
      "Resume el expediente CDE-DEMO-001.",
    ],
  },
  {
    key: "arquitectura",
    label: "Arquitectura (Planificación y Diseño)",
    audience: "interno",
    role: "revisor",
    tools: [
      "mi_cola_de_trabajo",
      "resumen_expediente",
      "agenda_comite",
      "buscar_normativa",
      "reglas_sector",
    ],
    instructions:
      "Apoyas a Arquitectura en la revisión de anteproyectos y planos técnicos: qué revisar primero, qué falta, qué dice la norma y qué lleva el Comité.",
    suggestions: [
      "¿Qué tengo atrasado en mi cola de revisión?",
      "¿Qué expedientes van al Comité y cuántos días llevan?",
      "¿Qué dice Convenios sobre techos planos?",
    ],
  },
  {
    key: "control_obras",
    label: "Control de Obras",
    audience: "interno",
    role: "control_obras",
    tools: [
      "mi_cola_de_trabajo",
      "resumen_expediente",
      "sanciones_pendientes",
      "propuestas_estatus",
      "catalogo_infracciones",
      "buscar_normativa",
      "reglas_sector",
    ],
    instructions:
      "Apoyas a los inspectores de Control de Obras: inspecciones y solicitudes pendientes, la norma aplicable en sitio, la infracción correcta del catálogo y los cierres. La sanción la emite el inspector.",
    suggestions: [
      "¿Qué inspecciones y solicitudes tengo pendientes?",
      "¿Qué infracción corresponde a trabajar fuera de horario?",
      "¿Qué sanciones siguen sin saldar?",
    ],
  },
  {
    key: "mensura",
    label: "Mensura",
    audience: "interno",
    role: "revisor",
    tools: [
      "mi_cola_de_trabajo",
      "agenda_mensura",
      "resumen_expediente",
      "buscar_normativa",
      "reglas_sector",
    ],
    instructions:
      "Apoyas a Mensura con su agenda de inspecciones topográficas, plazos de respuesta y la normativa de puntos de control.",
    suggestions: [
      "¿Qué solicitudes de Mensura vencen primero?",
      "¿Qué puntos de control son obligatorios?",
      "Resume el expediente CDE-DEMO-001.",
    ],
  },
  ...(["electrica", "hidrosanitaria", "paisajismo", "legal", "seguridad"] as const).map((dept) => ({
    key: dept,
    label: {
      electrica: "Electricidad",
      hidrosanitaria: "Hidrosanitaria",
      paisajismo: "Paisajismo",
      legal: "Legal",
      seguridad: "Seguridad",
    }[dept],
    audience: "interno" as const,
    role: "revisor",
    tools: ["mi_cola_de_trabajo", "resumen_expediente", "buscar_normativa", "reglas_sector"],
    instructions: "Apoyas al departamento con su cola de revisión y la normativa de su disciplina.",
    suggestions: [
      "¿Qué tengo pendiente de revisar?",
      "Resume el expediente CDE-DEMO-002.",
      "¿Qué dice la norma sobre paneles solares?",
    ],
  })),
  {
    key: "arquitecto",
    label: "Arquitecto",
    audience: "externo",
    role: "arquitecto",
    tools: [
      "mis_expedientes",
      "estado_expediente",
      "mis_pendientes_tramite",
      "buscar_normativa",
      "reglas_sector",
    ],
    instructions:
      "Atiendes a un arquitecto que tramita expedientes: lo que le falta para cerrar cada etapa, lo que le devolvieron y la normativa. Lenguaje técnico y claro, de usted.",
    suggestions: [
      "¿Qué me falta para cerrar la etapa de mis expedientes?",
      "¿Qué me devolvieron y por qué?",
      "¿Qué retiros pide el sector Riomar?",
    ],
  },
  {
    key: "contratista",
    label: "Contratista",
    audience: "externo",
    role: "contratista",
    tools: [
      "mis_expedientes",
      "estado_expediente",
      "mis_pendientes_obra",
      "catalogo_infracciones",
      "buscar_normativa",
    ],
    instructions:
      "Atiendes a un contratista: sus obras, los puntos de Mensura que debe pedir, la vigencia de su licencia, sus sanciones y las normas de ejecución. Lenguaje práctico, de usted.",
    suggestions: [
      "¿Qué inspecciones de Mensura me toca pedir?",
      "¿Cuándo vence mi licencia?",
      "¿Cuál es el horario permitido para trabajar en obra?",
    ],
  },
  {
    key: "propietario",
    label: "Propietario",
    audience: "externo",
    role: "propietario",
    tools: [
      "mis_propiedades",
      "estado_expediente",
      "buscar_normativa",
      "reglas_sector",
      "preparar_borrador",
    ],
    instructions:
      "Atiendes al propietario, que no es técnico: frases cortas y sencillas, de usted. Puedes preparar borradores privados de trámite; nunca dices que sometiste, abriste o enviaste algo: él abre el trámite desde «Mis Propiedades» y Costasur decide.",
    suggestions: [
      "¿En qué fase está mi trámite y qué me toca hacer?",
      "¿Qué retiros pide la normativa para mi solar?",
      "Quiero hacer una piscina: prepárame un borrador.",
    ],
  },
];

/** Rol de la base de cada perfil, en orden de prioridad (interno antes que externo). */
const ROLE_OF: Record<string, string> = {
  gobernanza: "gobernanza",
  administracion: "admin_general",
  arquitectura: "revision_tecnica",
  control_obras: "control_obras",
  mensura: "mensura",
  electrica: "electrica",
  hidrosanitaria: "hidrosanitaria",
  paisajismo: "paisajismo",
  legal: "legal",
  seguridad: "seguridad",
  arquitecto: "arquitecto",
  contratista: "contratista",
  propietario: "propietario",
};

// Un perfil externo con una herramienta interna es un error de programación: falla al cargar.
for (const p of PROFILES) {
  for (const name of p.tools) {
    const tool = TOOLS[name];
    if (!tool) throw new Error(`Perfil ${p.key}: herramienta desconocida ${name}`);
    if (p.audience === "externo" && tool.audience !== "externo") {
      throw new Error(`Perfil externo ${p.key} con herramienta interna ${name}`);
    }
  }
}

export const ALL_PROFILES: readonly Profile[] = PROFILES;

/** El perfil del usuario según sus roles activos (orden de PROFILES). */
export function profileForRoles(roles: string[]): Profile | null {
  return PROFILES.find((p) => roles.includes(ROLE_OF[p.key]!)) ?? null;
}

/** Roles de la base que el motor consulta para elegir el perfil. */
export const PROFILE_ROLES = Object.values(ROLE_OF);

export const publicProfile = (p: Profile): AiAssistantProfile => ({
  key: p.key,
  label: p.label,
  audience: p.audience,
  suggestions: p.suggestions,
});

export { EXTERNAL_RULES, INTERNAL_RULES };
