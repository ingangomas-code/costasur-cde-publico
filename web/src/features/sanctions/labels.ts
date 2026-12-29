import type { EnforcementSettlement, Infraction } from "@cde/shared";
import type { StatusTone } from "../../ui";

export const SETTLEMENT: Record<EnforcementSettlement, { label: string; tone: StatusTone }> = {
  pendiente: { label: "Pendiente de pago", tone: "warning" },
  saldada: { label: "Saldada", tone: "success" },
  cargada_cuenta: { label: "Cargada a la cuenta de servicios", tone: "danger" },
};

const usd = new Intl.NumberFormat("es-DO", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
export const formatUsd = (value: number | string | null) =>
  value === null ? "—" : usd.format(Number(value));

/** «por semana» / «por m²» / fijo. */
export function unitLabel(unit: string): string {
  if (unit === "por_semana") return "por semana";
  if (unit === "por_m2") return "por m²";
  return "fijo";
}

/** Cantidad que pide la infracción, o null si es fija. */
export function quantityLabel(unit: string): string | null {
  if (unit === "por_semana") return "Semanas";
  if (unit === "por_m2") return "Metros cuadrados";
  return null;
}

/**
 * Monto de referencia que calculará la BD: base × cantidad, ×factor si la infracción ya se
 * sancionó en el expediente. Solo para mostrarlo antes de registrar.
 */
export function previewAmount(
  infraction: Pick<Infraction, "reference_amount_usd" | "unit">,
  quantity: number,
  repeated: boolean,
  factor: number,
): number {
  const base = Number(infraction.reference_amount_usd ?? 0);
  const units = infraction.unit === "fijo" ? 1 : quantity;
  return base * units * (repeated ? factor : 1);
}
