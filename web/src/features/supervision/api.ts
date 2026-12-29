import type { DepartmentLoad, SupervisionResponse, WorkKind } from "@cde/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { statusColor, type ChartOption } from "../../ui";

/** Trabajo de los departamentos (GET /api/admin/supervision). Se refresca cada minuto. */
export function useSupervision() {
  return useQuery({
    queryKey: ["admin", "supervision"],
    queryFn: () => api.get<SupervisionResponse>("/api/admin/supervision"),
    refetchInterval: 60_000,
  });
}

export const WORK_KIND_LABELS: Record<WorkKind, { label: string; icon: string }> = {
  revision: { label: "Revisión de documento", icon: "rate_review" },
  inspeccion: { label: "Inspección", icon: "fact_check" },
  solicitud: { label: "Solicitud del contratista", icon: "assignment" },
};

/** Barras apiladas por departamento: trabajo a tiempo y atrasado (función pura, probable). */
export function departmentLoadOption(departments: DepartmentLoad[]): ChartOption {
  const rows = departments.filter((d) => d.pending > 0 || d.done30 > 0);
  return {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    legend: { bottom: 0 },
    grid: { left: 8, right: 16, top: 8, bottom: 36, containLabel: true },
    xAxis: { type: "value", minInterval: 1 },
    yAxis: { type: "category", inverse: true, data: rows.map((d) => d.name) },
    series: [
      {
        name: "Dentro del plazo",
        type: "bar",
        stack: "pendiente",
        barMaxWidth: 14,
        itemStyle: { color: statusColor("obra_activa"), borderRadius: [4, 0, 0, 4] },
        data: rows.map((d) => d.pending - d.overdue),
      },
      {
        name: "Atrasado",
        type: "bar",
        stack: "pendiente",
        barMaxWidth: 14,
        itemStyle: { color: statusColor("critica"), borderRadius: [0, 4, 4, 0] },
        data: rows.map((d) => d.overdue),
      },
    ],
  };
}
