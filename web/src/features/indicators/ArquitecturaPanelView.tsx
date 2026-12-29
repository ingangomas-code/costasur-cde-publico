import { ARCHITECTURE_INDICATORS, type ArquitecturaPanel } from "@cde/shared";
import { useMemo } from "react";
import { EChart, ErrorState, Skeleton } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { phaseShort } from "../portal/labels";
import { useArquitecturaPanel } from "./api";
import { phasesOption, queueOption, weeklyReviewsOption } from "./charts";
import { DataTable, FactTable, IndicatorTable } from "./IndicatorTable";
import { IndicatorTiles } from "./IndicatorTiles";
import { Card, DonutCard } from "./parts";
import { usePanelView, ViewSwitch } from "./ViewSwitch";

/**
 * Panel de Arquitectura: mide su flujo de revisión (procesos y planos): lo que entra, cuánto
 * tarda, cuánto se devuelve y cuántas vueltas da un plano. Se ve como gráficos o como lista, con
 * las mismas cifras. Lo ven Arquitectura y Administración General.
 */
export function ArquitecturaPanelView() {
  const panel = useArquitecturaPanel();
  const [view, setView] = usePanelView();
  if (panel.error) return <ErrorState error={panel.error} onRetry={() => void panel.refetch()} />;
  const data = panel.data;
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SectionTitle
          eyebrow="Arquitectura · revisión de procesos y planos"
          title="Indicadores del departamento"
        />
        <div className="flex flex-wrap items-center gap-3">
          {data && (
            <span className="text-caption text-muted">
              {data.queue.pending} planos en cola · {data.queue.reviewed90} dictámenes en 90 días
            </span>
          )}
          <ViewSwitch view={view} onChange={setView} label="Vista del panel de Arquitectura" />
        </div>
      </div>

      {view === "graficos" ? (
        <IndicatorTiles
          label="Indicadores de Arquitectura"
          lead="A2"
          defs={ARCHITECTURE_INDICATORS}
          values={data?.indicators}
          loading={panel.isLoading}
        />
      ) : (
        <Card>
          <IndicatorTable
            caption="Indicadores de Arquitectura"
            defs={ARCHITECTURE_INDICATORS}
            values={data?.indicators}
          />
        </Card>
      )}

      {panel.isLoading || !data ? (
        <Skeleton className="h-80 rounded-panel" />
      ) : view === "graficos" ? (
        <ChartsView data={data} />
      ) : (
        <ListView data={data} />
      )}
      <p className="text-caption text-muted">
        Metas propuestas por el CDE según el flujo de revisión; se ajustan con el departamento.
        Comité y Directorio se activan en la ola R2.
      </p>
    </div>
  );
}

const weekLabel = (week: string) => `${week.slice(8)}/${week.slice(5, 7)}`;

function ChartsView({ data }: { data: ArquitecturaPanel }) {
  const weekly = useMemo(() => weeklyReviewsOption(data.weekly), [data.weekly]);
  const reviewers = useMemo(() => queueOption(data.queue.byReviewer), [data.queue.byReviewer]);
  const disciplines = useMemo(() => queueOption(data.disciplines), [data.disciplines]);
  const phaseRows = useMemo(
    () => data.phases.map((p) => ({ name: phaseShort(p.phase), projects: p.projects })),
    [data.phases],
  );
  const phases = useMemo(() => phasesOption(phaseRows), [phaseRows]);
  const d = data.decisions;
  return (
    <>
      <div className="grid gap-6 xl:grid-cols-3">
        <DonutCard
          eyebrow="Últimos 90 días"
          title="Resultado de los dictámenes"
          centerLabel="dictámenes"
          slices={[
            { name: "Aprobados", value: d.approved, tone: "ok" },
            { name: "Devueltos", value: d.returned, tone: "warn" },
            { name: "Rechazados", value: d.rejected, tone: "bad" },
          ]}
        />
        <Card className="xl:col-span-2">
          <SectionTitle eyebrow="Ritmo de revisión" title="Dictámenes por semana" />
          {data.weekly.length ? (
            <EChart
              className="mt-4"
              height={250}
              option={weekly}
              ariaLabel={`Dictámenes por semana en las últimas 12 semanas: ${data.weekly.map((w) => `${w.week}: ${w.approved} aprobados, ${w.returned} devueltos`).join("; ")}`}
            />
          ) : (
            <p className="mt-6 text-sm text-muted">Aún no hay dictámenes en las últimas semanas.</p>
          )}
        </Card>
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <DonutCard
          eyebrow="Cola de revisión"
          title="Planos en cola"
          centerLabel="planos"
          slices={[
            { name: "En plazo", value: data.queue.pending - data.queue.overdue, tone: "ok" },
            { name: "Atrasados", value: data.queue.overdue, tone: "bad" },
          ]}
          note={
            <>
              El más antiguo lleva <b className="text-ink">{data.queue.oldestDays}</b> días hábiles.
            </>
          }
        />
        <Card className="xl:col-span-2">
          <SectionTitle eyebrow="Cola de revisión" title="Planos en cola por revisor" />
          <EChart
            className="mt-4"
            height={Math.max(180, data.queue.byReviewer.length * 40 + 60)}
            option={reviewers}
            ariaLabel={`Planos en cola por revisor: ${data.queue.byReviewer.map((r) => `${r.name} ${r.pending}, ${r.overdue} atrasados`).join("; ")}`}
          />
        </Card>
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <SectionTitle eyebrow="Proceso" title="Expedientes por fase de revisión" />
          <EChart
            className="mt-4"
            height={240}
            option={phases}
            ariaLabel={`Expedientes por fase: ${phaseRows.map((p) => `${p.name} ${p.projects}`).join(", ")}`}
          />
        </Card>
        <Card>
          <SectionTitle eyebrow="Planos técnicos" title="En espera de disciplinas" />
          {data.disciplines.length ? (
            <EChart
              className="mt-4"
              height={Math.max(160, data.disciplines.length * 44 + 60)}
              option={disciplines}
              ariaLabel={`Planos técnicos en espera por disciplina: ${data.disciplines.map((x) => `${x.name} ${x.pending}, ${x.overdue} atrasados`).join("; ")}`}
            />
          ) : (
            <p className="mt-6 text-sm text-muted">Ninguna disciplina tiene planos en espera.</p>
          )}
          <p className="mt-3 text-caption text-muted">
            Arquitectura no cierra los planos técnicos sin Eléctrica, Hidrosanitaria y Paisajismo.
          </p>
        </Card>
      </div>
    </>
  );
}

/** Las mismas cifras que los gráficos, en tablas. */
function ListView({ data }: { data: ArquitecturaPanel }) {
  const d = data.decisions;
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Card>
        <SectionTitle eyebrow="Últimos 90 días" title="Resultado de los dictámenes" />
        <div className="mt-4">
          <FactTable
            caption="Dictámenes de los últimos 90 días por resultado"
            rows={[
              ["Aprobados", d.approved],
              ["Devueltos", d.returned],
              ["Rechazados", d.rejected],
              ["Total", d.approved + d.returned + d.rejected],
            ]}
          />
        </div>
      </Card>
      <Card>
        <SectionTitle eyebrow="Cola de revisión" title="Planos en cola por revisor" />
        <div className="mt-4">
          <DataTable
            caption="Planos en cola por revisor"
            columns={["Revisor", "En cola", "Atrasados"]}
            rows={[
              ...data.queue.byReviewer.map((r) => [r.name, r.pending, r.overdue]),
              ["Total", data.queue.pending, data.queue.overdue],
            ]}
          />
        </div>
        <p className="mt-3 text-caption text-muted">
          El más antiguo lleva <b className="text-ink">{data.queue.oldestDays}</b> días hábiles.
        </p>
      </Card>
      <Card>
        <SectionTitle eyebrow="Ritmo de revisión" title="Dictámenes por semana" />
        <div className="mt-4">
          <DataTable
            caption="Dictámenes por semana en las últimas 12 semanas"
            columns={["Semana del", "Aprobados", "Devueltos o rechazados"]}
            rows={data.weekly.map((w) => [weekLabel(w.week), w.approved, w.returned])}
            empty="Aún no hay dictámenes en las últimas semanas."
          />
        </div>
      </Card>
      <div className="space-y-6">
        <Card>
          <SectionTitle eyebrow="Proceso" title="Expedientes por fase de revisión" />
          <div className="mt-4">
            <DataTable
              caption="Expedientes por fase de revisión"
              columns={["Fase", "Expedientes"]}
              rows={data.phases.map((p) => [phaseShort(p.phase), p.projects])}
            />
          </div>
        </Card>
        <Card>
          <SectionTitle eyebrow="Planos técnicos" title="En espera de disciplinas" />
          <div className="mt-4">
            <DataTable
              caption="Planos técnicos en espera por disciplina"
              columns={["Disciplina", "En espera", "Atrasados"]}
              rows={data.disciplines.map((x) => [x.name, x.pending, x.overdue])}
              empty="Ninguna disciplina tiene planos en espera."
            />
          </div>
        </Card>
      </div>
    </div>
  );
}
