import type { ExtensionStatus, ProjectPhase, StatusTrigger } from "@cde/shared";
import type { StatusTone } from "../../ui";

export type ValidityAudience = "propietario" | "contratista" | "control" | "lectura";

/** Una sola regla para todas las pantallas: la vigencia se sigue con la obra activa y al cierre. */
export function showsValidity(project: { phase: ProjectPhase }) {
  return project.phase === "obra_activa" || project.phase === "cierre";
}

/** Tono por días restantes, con los umbrales de aviso (60, 30, 15). */
export function validityTone(daysLeft: number | null, status: string): StatusTone {
  if (status !== "issued" || daysLeft === null || daysLeft < 0) return "danger";
  if (daysLeft <= 15) return "danger";
  if (daysLeft <= 30) return "warning";
  if (daysLeft <= 60) return "info";
  return "success";
}

export function validityText(daysLeft: number | null, status: string): string {
  if (status === "suspended") return "Suspendida";
  if (status === "revoked") return "Revocada";
  if (status === "expired" || (daysLeft !== null && daysLeft < 0)) return "Vencida";
  if (daysLeft === 0) return "Vence hoy";
  return `Vigente · ${daysLeft} ${daysLeft === 1 ? "día" : "días"}`;
}

export const EXTENSION_STATUS: Record<ExtensionStatus, { label: string; tone: StatusTone }> = {
  pendiente: { label: "Pendiente del Directorio", tone: "warning" },
  aprobada: { label: "Aprobada", tone: "success" },
  rechazada: { label: "Rechazada", tone: "danger" },
};

export const TRIGGER_LABELS: Record<StatusTrigger, string> = {
  "12_meses": "12 meses de obra sin prórroga",
  "5_anios": "5 años desde la compra sin construir",
};

const DAY = new Intl.DateTimeFormat("es-DO", { dateStyle: "medium", timeZone: "UTC" });
export const formatDay = (value: string) => DAY.format(new Date(`${value}T00:00:00Z`));

/** aaaa-mm-dd + n días. */
export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
