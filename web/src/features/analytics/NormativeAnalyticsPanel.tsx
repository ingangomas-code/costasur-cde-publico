import type { NormativeAnalytics } from "@cde/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "../../lib/api";
import { EChart, ErrorState, Skeleton } from "../../ui";
import { Card } from "../indicators/parts";
import { SectionTitle } from "../portal/PageLayout";
import {
  committeeOption,
  compliancePct,
  sanctionsOption,
  sanctionsPer10,
  sanctionsRateOption,
  SECTION_LABELS,
  surveyComplianceOption,
} from "./charts";

export const analyticsKey = ["analitica", "normativa"] as const;

export function useNormativeAnalytics() {
  return useQuery({
    queryKey: analyticsKey,
    queryFn: () => api.get<NormativeAnalytics>("/api/analitica/normativa"),
  });
}

const RECOMMENDATION: Record<string, string> = {
  favorable: "Favorable",
  condicionada: "Condicionada",
  desfavorable: "Desfavorable",
};

/**
 * Analítica normativa (R4.5): sanciones por sección del Manual §9, cumplimiento por tipología
 * de sector y tiempos del Comité de Diseño al Directorio. Solo agregados (Administración
 * General y Gobernanza); las cifras salen del trabajo registrado en el CDE.
 */
export function NormativeAnalyticsPanel() {
  const query = useNormativeAnalytics();
  if (query.isLoading) return <Skeleton className="h-72 rounded-panel" />;
  if (query.error || !query.data) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }
  return <Panels data={query.data} />;
}

function Panels({ data }: { data: NormativeAnalytics }) {
  const sanctions = useMemo(() => sanctionsOption(data.sanctions_by_section), [data]);
  const surveys = useMemo(() => surveyComplianceOption(data.compliance_by_typology), [data]);
  const rate = useMemo(() => sanctionsRateOption(data.compliance_by_typology), [data]);
  const board = data.committee_to_board;
  const boardChart = useMemo(() => committeeOption(board), [board]);
  const types = data.compliance_by_typology;

  return (
    <section aria-label="Analítica normativa" className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <SectionTitle eyebrow="Manual 2026 §9 · referencia" title="Sanciones por sección" />
          {data.sanctions_by_section.length ? (
            <EChart
              className="mt-4"
              height={Math.max(200, data.sanctions_by_section.length * 48 + 70)}
              option={sanctions}
              ariaLabel={`Sanciones por sección del Manual: ${data.sanctions_by_section
                .map(
                  (s) =>
                    `${SECTION_LABELS[s.section] ?? s.section}: ${s.total} (${s.saldadas} saldadas, ${s.pendientes} pendientes, ${s.cargadas} cargadas a la cuenta)`,
                )
                .join("; ")}`}
            />
          ) : (
            <p className="mt-6 text-sm text-muted">Aún no hay sanciones del catálogo.</p>
          )}
        </Card>
        <Card>
          <SectionTitle eyebrow="Comité de Diseño → Directorio" title="Tiempo de decisión" />
          <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
            <Figure label="Mediana" value={days(board.median_days)} />
            <Figure label="Percentil 75" value={days(board.p75_days)} />
            <Figure label="Expedientes" value={String(board.count)} />
          </dl>
          {board.count ? (
            <EChart
              className="mt-2"
              height={220}
              option={boardChart}
              ariaLabel={`Días del Comité al Directorio en ${board.count} expedientes: ${board.buckets
                .map((b) => `${b.label}: ${b.count}`)
                .join(", ")}`}
            />
          ) : null}
          {board.by_recommendation.length > 0 && (
            <p className="mt-2 text-caption text-muted">
              Mediana según la recomendación del Comité:{" "}
              {board.by_recommendation
                .map(
                  (r) =>
                    `${RECOMMENDATION[r.recommendation] ?? r.recommendation} ${days(r.median_days)} (${r.count})`,
                )
                .join(" · ")}
              .
            </p>
          )}
        </Card>
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <SectionTitle eyebrow="Cumplimiento por tipología" title="Mensura sin «no conforme»" />
          <EChart
            className="mt-4"
            height={240}
            option={surveys}
            ariaLabel={`Inspecciones de Mensura sin «no conforme» por tipología: ${types
              .map((t) => `${t.typology} ${compliancePct(t) ?? "sin datos"} % de ${t.surveys}`)
              .join("; ")}`}
          />
        </Card>
        <Card>
          <SectionTitle eyebrow="Cumplimiento por tipología" title="Sanciones por cada 10 obras" />
          <EChart
            className="mt-4"
            height={240}
            option={rate}
            ariaLabel={`Sanciones por cada 10 obras por tipología: ${types
              .map((t) => `${t.typology} ${sanctionsPer10(t) ?? "sin datos"} (${t.works} obras)`)
              .join("; ")}`}
          />
        </Card>
      </div>
      <p className="text-caption text-muted">
        Cifras del trabajo registrado en el CDE (inspecciones, sanciones y decisiones). Los montos
        de las sanciones son referencia: el CDE no cobra.
      </p>
    </section>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-panel bg-canvas-sunken px-3 py-2">
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="text-lg font-semibold text-ink">{value}</dd>
    </div>
  );
}

function days(value: number | null): string {
  return value === null ? "—" : `${value.toLocaleString("es-DO")} días`;
}
