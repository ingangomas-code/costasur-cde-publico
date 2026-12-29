import type { ProjectPhase, WorkType } from "@cde/shared";

export type RegistrationAudience = "propietario" | "contratista" | "control" | "lectura";

/** Una sola regla para todas las pantallas: el registro se llena en inicio de obra y se consulta después. */
export function showsWorksRegistration(project: { phase: ProjectPhase }) {
  return ["inicio_obra", "obra_activa", "cierre"].includes(project.phase);
}

export const WORK_TYPE_LABELS: Record<WorkType, string> = {
  construccion_villa: "Construcción de villa",
  remodelacion_anexos: "Remodelación / anexos",
  demolicion: "Demolición",
  mantenimiento: "Mantenimiento",
  paisajismo: "Paisajismo",
  paneles_solares: "Paneles solares",
};

/**
 * Compromisos del Formulario de Registro de Obra CSD-PLD-FOR-01.05 VR.5, resumidos. El plazo
 * es la vigencia de la licencia de este trámite (12 meses; más corta en mantenimiento).
 */
export const commitments = (months: number) => [
  `La obra, una vez iniciada, se completa en un máximo de ${months} meses; el Directorio de Planificación puede extender el plazo si se justifica.`,
  "Propietario y contratista cumplen las disposiciones legales del Gobierno (arbitrios, permisos ambientales y demás).",
  "Control de Obras puede entrar a la propiedad e inspeccionar todos los trabajos.",
  "Costasur queda exento de responsabilidad jurídica sobre la obra y sus trabajadores.",
  "Propietario y contratista asumen los daños a cualquier línea de servicios afectada.",
  "Costasur puede suspender la obra o exigir correcciones si detecta una excepción a sus normas.",
  "El propietario asume la tasa de emisión de la licencia si el contratista no la paga.",
];

/** Última fecha dentro de la vigencia de la licencia, contando desde hoy (aaaa-mm-dd). */
export function validityLimit(today: string, months: number): string {
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const limit = new Date(Date.UTC(y, m - 1 + months, d));
  return limit.toISOString().slice(0, 10);
}

const DAY = new Intl.DateTimeFormat("es-DO", { dateStyle: "long", timeZone: "UTC" });
const MOMENT = new Intl.DateTimeFormat("es-DO", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Santo_Domingo",
});

/** «2027-09-30» → «30 de septiembre de 2027» (fecha sin hora: no se desplaza por zona). */
export const formatDay = (value: string) => DAY.format(new Date(`${value}T00:00:00Z`));
export const formatMoment = (value: string) => MOMENT.format(new Date(value));

/** Fecha de hoy en Casa de Campo (aaaa-mm-dd). */
export function todayInSantoDomingo(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(now);
}

export const rd = new Intl.NumberFormat("es-DO", {
  style: "currency",
  currency: "DOP",
  maximumFractionDigits: 0,
});
