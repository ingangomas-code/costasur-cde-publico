import type {
  ArquitecturaPanel,
  ControlObrasPanel,
  IndicatorDef,
  SectorsResponse,
  SupervisorSuggestionResponse,
} from "@cde/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";

/** Paneles de indicadores (migración 0055). Se refrescan cada dos minutos. */
export function useControlObrasPanel(enabled = true) {
  return useQuery({
    queryKey: ["indicadores", "control-obras"],
    queryFn: () => api.get<ControlObrasPanel>("/api/indicadores/control-obras"),
    refetchInterval: 120_000,
    enabled,
  });
}

export function useArquitecturaPanel(enabled = true) {
  return useQuery({
    queryKey: ["indicadores", "arquitectura"],
    queryFn: () => api.get<ArquitecturaPanel>("/api/indicadores/arquitectura"),
    refetchInterval: 120_000,
    enabled,
  });
}

export function useSectors() {
  return useQuery({
    queryKey: ["kb", "sectores"],
    queryFn: () => api.get<SectorsResponse>("/api/kb/sectores"),
    select: (data) => data.sectors,
    staleTime: 60 * 60 * 1000,
  });
}

export function useSupervisorSuggestion(sector: string) {
  return useQuery({
    queryKey: ["indicadores", "asignacion", sector],
    queryFn: () =>
      api.get<SupervisorSuggestionResponse>(
        `/api/indicadores/control-obras/asignacion?sector=${encodeURIComponent(sector)}`,
      ),
    select: (data) => data.suggestions,
    enabled: sector !== "",
  });
}

export type IndicatorStatus = "ok" | "bad" | "pending";

/** ¿Cumple la meta? Sin valor o sin meta, el indicador está pendiente (no se pinta como fallo). */
export function indicatorStatus(
  def: IndicatorDef,
  value: number | null,
  goal: number | null,
): IndicatorStatus {
  if (value === null || goal === null) return "pending";
  return (def.better === "higher" ? value >= goal : value <= goal) ? "ok" : "bad";
}

export function formatIndicator(def: IndicatorDef, value: number | null): string {
  if (value === null) return "—";
  const number = value.toLocaleString("es-DO", { maximumFractionDigits: 1 });
  return def.unit === "%" ? `${number} %` : number;
}
