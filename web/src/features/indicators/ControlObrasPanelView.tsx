import { CONTROL_ALERT_LABELS, CONTROL_INDICATORS, type ControlObrasPanel } from "@cde/shared";
import { useMemo, useState } from "react";
import { cn, EChart, ErrorState, FormField, Select, Skeleton } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useControlObrasPanel, useSectors, useSupervisorSuggestion } from "./api";
import {
  alertsOption,
  requestsDonutOption,
  supervisorLoadOption,
  supervisorVisitsOption,
  visitsBurnupOption,
} from "./charts";
import { ContractorsCard, TeamCard } from "./ControlTeam";
import { DataTable, FactTable, IndicatorTable } from "./IndicatorTable";
import { IndicatorTiles } from "./IndicatorTiles";
import { Card, DonutCard, Figure } from "./parts";
import { usePanelView, ViewSwitch } from "./ViewSwitch";

/**
 * Panel de Control de Obras: los indicadores que el jefe del departamento lleva hoy en Excel
 * (inspección de cumplimiento, no avance de obra). Se ve de dos formas con las mismas cifras:
 * gráficos o lista.
 *   * Jefe del departamento y Administración General: todo el departamento, el equipo de
 *     supervisores, el ICC de todos los contratistas y la asignación de obras nuevas.
 *   * Cada supervisor: el mismo panel con sus obras, sus visitas y sus solicitudes.
 */
export function ControlObrasPanelView() {
  const panel = useControlObrasPanel();
  const [view, setView] = usePanelView();
  if (panel.error) return <ErrorState error={panel.error} onRetry={() => void panel.refetch()} />;
  const data = panel.data;
  const mine = data?.scope === "supervisor";
  const iccGoal = data?.indicators.find((i) => i.code === "I5")?.goal ?? null;
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SectionTitle
          eyebrow={
            mine
              ? `Control de Obras · ${data?.supervisorName ?? "supervisor"}`
              : "Control de Obras · inspección de cumplimiento"
          }
          title={mine ? "Mis indicadores" : "Indicadores del departamento"}
        />
        <div className="flex flex-wrap items-center gap-3">
          {data && (
            <span className="text-caption text-muted">
              {data.portfolio.activeWorks} {mine ? "obras a mi cargo" : "obras en la cartera"}
            </span>
          )}
          <ViewSwitch view={view} onChange={setView} label="Vista del panel de Control de Obras" />
        </div>
      </div>

      {view === "graficos" ? (
        <IndicatorTiles
          label="Indicadores de Control de Obras"
          lead="I2"
          defs={CONTROL_INDICATORS}
          values={data?.indicators}
          loading={panel.isLoading}
        />
      ) : (
        <Card>
          <IndicatorTable
            caption="Indicadores de Control de Obras"
            defs={CONTROL_INDICATORS}
            values={data?.indicators}
          />
        </Card>
      )}

      {panel.isLoading || !data ? (
        <Skeleton className="h-80 rounded-panel" />
      ) : (
        <>
          {view === "graficos" ? <ChartsView data={data} /> : <ListView data={data} />}
          {data.team && <TeamCard team={data.team} view={view} />}
          <ContractorsCard
            contractors={data.contractors}
            formula={data.iccFormula}
            goal={iccGoal}
            view={view}
          />
          {!mine && <AssignmentCard />}
          <p className="text-caption text-muted">
            {mine
              ? "Tus obras, tus visitas y las solicitudes a tu cargo. La comparación del equipo y el reparto de obras los lleva el jefe del departamento. "
              : ""}
            Semáforo de la cartera (rojo, amarillo, verde) y ruta de los supervisores: por definir
            con el jefe del departamento. El ICC usa una fórmula provisional. No se muestran valores
            inventados.
          </p>
        </>
      )}
    </div>
  );
}

function ChartsView({ data }: { data: ControlObrasPanel }) {
  const b = data.breakdown;
  return (
    <>
      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
        <DonutCard
          eyebrow="I1 · Cobertura"
          title="Obras inspeccionadas"
          centerLabel="obras"
          slices={[
            { name: "Con inspección", value: b.coverage.inspected, tone: "ok" },
            { name: "Sin inspección", value: b.coverage.notInspected, tone: "warn" },
          ]}
        />
        <DonutCard
          eyebrow="I2 · Hitos"
          title="Hitos verificados"
          centerLabel="hitos"
          slices={[
            { name: "Verificados", value: b.milestones.verified, tone: "ok" },
            { name: "Sin verificar", value: b.milestones.unverified, tone: "warn" },
          ]}
        />
        <DonutCard
          eyebrow="I3 · I4 · Hallazgos"
          title="Hallazgos de inspección"
          centerLabel="hallazgos"
          slices={[
            { name: "Cerrados", value: b.findings.resolved, tone: "ok" },
            { name: "Abiertos en plazo", value: b.findings.openOnTime, tone: "warn" },
            { name: "Vencidos", value: b.findings.overdue, tone: "bad" },
          ]}
        />
        <DonutCard
          eyebrow="I6 · Cartel de obra"
          title="Cartel visible"
          centerLabel="comprobadas"
          slices={[
            { name: "Con cartel", value: b.sign.posted, tone: "ok" },
            { name: "Sin cartel", value: b.sign.notPosted, tone: "bad" },
          ]}
          note={
            b.sign.unchecked > 0
              ? `${b.sign.unchecked} obras aún sin comprobar: no cuentan como cumplidas.`
              : undefined
          }
        />
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <VisitsCard data={data} />
        <RequestsCard data={data} />
      </div>
      {data.scope === "departamento" ? (
        <div className="grid gap-6 xl:grid-cols-2">
          <CapacityCard data={data} />
          <AlertsCard data={data} />
        </div>
      ) : (
        <AlertsCard data={data} />
      )}
    </>
  );
}

function VisitsCard({ data }: { data: ControlObrasPanel }) {
  const v = data.visits;
  const diff = v.reported - v.goalToDate;
  const burnup = useMemo(() => visitsBurnupOption(v), [v]);
  const bySupervisor = useMemo(() => supervisorVisitsOption(v), [v]);
  return (
    <Card className="xl:col-span-2">
      <SectionTitle
        eyebrow={`Mes ${v.month} · día hábil ${v.businessDaysElapsed} de ${v.businessDays}`}
        title="Visitas del mes contra la meta"
        aside={
          <span
            className={cn(
              "rounded-full px-3 py-1.5 text-xs font-semibold",
              diff >= 0 ? "bg-success-soft text-success" : "bg-danger-soft text-danger",
            )}
          >
            {diff >= 0 ? "Por encima" : "Por debajo"} ({diff >= 0 ? "+" : ""}
            {diff})
          </span>
        }
      />
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <Figure label="Visitas reportadas" value={v.reported} />
        <Figure label="Meta a la fecha" value={v.goalToDate} />
        <Figure label="Meta del mes" value={v.goalMonth} />
      </div>
      <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <EChart
          height={260}
          option={burnup}
          ariaLabel={`Visitas acumuladas del mes: ${v.reported} reportadas frente a una meta a la fecha de ${v.goalToDate} y ${v.goalMonth} para el mes completo`}
        />
        <div>
          <p className="text-caption text-muted">Por supervisor</p>
          <EChart
            className="mt-1"
            height={236}
            option={bySupervisor}
            ariaLabel={`Visitas del mes por supervisor: ${v.bySupervisor.map((s) => `${s.name} ${s.visits}`).join(", ")}; meta a la fecha por persona ${v.goalPerSupervisor ?? "sin definir"}`}
          />
        </div>
      </div>
      <p className="mt-3 text-caption text-muted">
        La meta sale de la capacidad del equipo, no de la demanda de la cartera. La visita que no se
        reporta no cuenta.
      </p>
    </Card>
  );
}

function RequestsCard({ data }: { data: ControlObrasPanel }) {
  const r = data.requests;
  const option = useMemo(() => requestsDonutOption(r), [r]);
  const mine = data.scope === "supervisor";
  return (
    <Card>
      <SectionTitle
        eyebrow="Contratistas"
        title={mine ? "Mis solicitudes sin cerrar" : "Solicitudes sin cerrar"}
      />
      {r.open > 0 ? (
        <EChart
          className="mt-2"
          height={250}
          option={option}
          ariaLabel={`Solicitudes sin cerrar: ${r.open}, de ellas ${r.overdue} vencidas`}
        />
      ) : (
        <p className="mt-6 text-sm text-muted">No hay solicitudes sin cerrar.</p>
      )}
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
        {!mine && (
          <div>
            <dt className="text-caption text-muted">Sin responsable</dt>
            <dd className={cn("font-semibold", r.unassigned > 0 ? "text-danger" : "text-ink")}>
              {r.unassigned}
            </dd>
          </div>
        )}
        <div>
          <dt className="text-caption text-muted">La más antigua</dt>
          <dd className="font-semibold text-ink">{r.oldestDays} días</dd>
        </div>
      </dl>
      {r.byFollowUp.length > 0 && (
        <ul
          className="mt-4 space-y-1 border-t border-line pt-3 text-sm"
          aria-label="Solicitudes sin cerrar por responsable"
        >
          {r.byFollowUp.map((f) => (
            <li key={f.name ?? "sin-asignar"} className="flex justify-between gap-3">
              <span className="truncate text-muted">{f.name ?? "Sin asignar"}</span>
              <span className="font-semibold text-ink">{f.open}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function CapacityCard({ data }: { data: ControlObrasPanel }) {
  const c = data.capacity;
  const option = useMemo(() => supervisorLoadOption(c), [c]);
  const over = (c.loadPct ?? 0) > 100;
  return (
    <Card>
      <SectionTitle eyebrow="El argumento para pedir plazas" title="Carga y capacidad" />
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <Figure
          label="Carga frente a capacidad"
          value={`${c.loadPct ?? "—"} %`}
          tone={over ? "danger" : "ink"}
        />
        <Figure label="Demanda (visitas/semana)" value={c.weeklyDemand} />
        <Figure
          label="Déficit de plazas"
          value={c.deficit ?? "—"}
          tone={(c.deficit ?? 0) > 0 ? "danger" : "ink"}
        />
      </div>
      <EChart
        className="mt-4"
        height={Math.max(150, c.bySupervisor.length * 46 + 30)}
        option={option}
        ariaLabel={`Carga semanal por supervisor: ${c.bySupervisor.map((s) => `${s.name} ${s.weeklyLoad}`).join(", ")}`}
      />
      <p className="mt-3 text-sm text-muted">
        Capacidad del equipo: <b className="text-ink">{c.weeklyCapacity}</b> visitas por semana ·
        supervisores necesarios <b className="text-ink">{c.supervisorsNeeded ?? "—"}</b> ·
        disponibles <b className="text-ink">{c.supervisorsAvailable}</b>
      </p>
      <p className="mt-2 text-caption text-muted">
        Frecuencia de visitas por obra provisional: se ajusta cuando el departamento confirme su
        fórmula.
      </p>
    </Card>
  );
}

function PendingAlerts({ alerts }: { alerts: ControlObrasPanel["alerts"] }) {
  const pending = alerts.filter((a) => a.count === null);
  if (pending.length === 0) return null;
  return (
    <div className="mt-4 border-t border-line pt-3">
      <p className="text-caption text-muted">Por definir con el departamento</p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {pending.map((a) => (
          <li
            key={a.key}
            className="rounded-full border border-dashed border-line-strong px-2.5 py-1 text-caption text-muted"
          >
            {CONTROL_ALERT_LABELS[a.key] ?? a.key}
          </li>
        ))}
      </ul>
    </div>
  );
}

function AlertsCard({ data }: { data: ControlObrasPanel }) {
  const option = useMemo(() => alertsOption(data.alerts), [data.alerts]);
  const counted = data.alerts.filter((a) => a.count !== null);
  return (
    <Card>
      <SectionTitle eyebrow="Seguimiento" title="Lo que hay que revisar" />
      <EChart
        className="mt-4"
        height={counted.length * 34 + 30}
        option={option}
        ariaLabel={`Alertas: ${counted.map((a) => `${CONTROL_ALERT_LABELS[a.key] ?? a.key} ${a.count}`).join(", ")}`}
      />
      <PendingAlerts alerts={data.alerts} />
    </Card>
  );
}

/** Las mismas cifras que los gráficos, en tablas. */
function ListView({ data }: { data: ControlObrasPanel }) {
  const { visits: v, requests: r, capacity: c, breakdown: b } = data;
  const mine = data.scope === "supervisor";
  const counted = data.alerts.filter((a): a is { key: string; count: number } => a.count !== null);
  return (
    <>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <SectionTitle
            eyebrow={`Mes ${v.month} · día hábil ${v.businessDaysElapsed} de ${v.businessDays}`}
            title="Visitas del mes contra la meta"
          />
          <div className="mt-4">
            <FactTable
              caption="Visitas del mes"
              rows={[
                ["Visitas reportadas", v.reported, v.reported < v.goalToDate],
                ["Meta a la fecha", v.goalToDate],
                ["Meta del mes", v.goalMonth],
                ["Meta a la fecha por supervisor", v.goalPerSupervisor ?? "—"],
                ...v.bySupervisor.map(
                  (s) => [`Visitas de ${s.name}`, s.visits] as [string, number],
                ),
              ]}
            />
          </div>
        </Card>
        <Card>
          <SectionTitle eyebrow="Contratistas" title="Solicitudes sin cerrar" />
          <div className="mt-4">
            <FactTable
              caption="Solicitudes de contratistas sin cerrar"
              rows={[
                ["Sin cerrar", r.open],
                ["Vencidas", r.overdue, r.overdue > 0],
                ...(mine
                  ? []
                  : [
                      ["Sin responsable", r.unassigned, r.unassigned > 0] as [
                        string,
                        number,
                        boolean,
                      ],
                    ]),
                ["La más antigua (días)", r.oldestDays],
                ["Promedio de cierre (días)", r.averageDays ?? "—"],
                ...r.byFollowUp.map(
                  (f) =>
                    [`A cargo de ${f.name ?? "nadie (sin asignar)"}`, f.open] as [string, number],
                ),
              ]}
            />
          </div>
        </Card>
        {!mine && (
          <Card>
            <SectionTitle eyebrow="El argumento para pedir plazas" title="Carga y capacidad" />
            <div className="mt-4">
              <FactTable
                caption="Carga y capacidad del equipo"
                rows={[
                  ["Carga frente a capacidad", `${c.loadPct ?? "—"} %`, (c.loadPct ?? 0) > 100],
                  ["Demanda (visitas por semana)", c.weeklyDemand],
                  ["Capacidad del equipo (visitas por semana)", c.weeklyCapacity],
                  ["Supervisores necesarios", c.supervisorsNeeded ?? "—"],
                  ["Supervisores disponibles", c.supervisorsAvailable],
                  ["Déficit de plazas", c.deficit ?? "—", (c.deficit ?? 0) > 0],
                ]}
              />
            </div>
            <div className="mt-5">
              <DataTable
                caption="Carga por supervisor"
                columns={["Supervisor", "Obras", "Visitas por semana"]}
                rows={c.bySupervisor.map((s) => [s.name, s.works, s.weeklyLoad])}
                empty="Aún no hay supervisores con obras asignadas."
              />
            </div>
          </Card>
        )}
        <Card>
          <SectionTitle eyebrow="Desglose de los indicadores" title="De dónde salen las cifras" />
          <div className="mt-4">
            <FactTable
              caption="Desglose de los indicadores"
              rows={[
                ["Obras con inspección", b.coverage.inspected],
                ["Obras sin inspección", b.coverage.notInspected, b.coverage.notInspected > 0],
                ["Hitos verificados", b.milestones.verified],
                ["Hitos sin verificar", b.milestones.unverified],
                ["Hallazgos cerrados", b.findings.resolved],
                ["Hallazgos abiertos en plazo", b.findings.openOnTime],
                ["Hallazgos vencidos", b.findings.overdue, b.findings.overdue > 0],
                ["Obras con cartel", b.sign.posted],
                ["Obras sin cartel", b.sign.notPosted, b.sign.notPosted > 0],
                ["Obras con el cartel sin comprobar", b.sign.unchecked],
              ]}
            />
          </div>
        </Card>
      </div>
      <Card>
        <SectionTitle eyebrow="Seguimiento" title="Lo que hay que revisar" />
        <div className="mt-4">
          <FactTable
            caption="Alertas de seguimiento"
            rows={counted
              .sort((a, b2) => b2.count - a.count)
              .map((a) => [CONTROL_ALERT_LABELS[a.key] ?? a.key, a.count, a.count > 0])}
          />
        </div>
        <PendingAlerts alerts={data.alerts} />
      </Card>
    </>
  );
}

function AssignmentCard() {
  const sectors = useSectors();
  const [sector, setSector] = useState("");
  const suggestion = useSupervisorSuggestion(sector);
  const rows = suggestion.data ?? [];
  const chosen = rows.find((s) => s.suggested);
  const maxLoad = Math.max(1, ...rows.map((s) => Number(s.weekly_load)));
  return (
    <Card>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div>
          <SectionTitle eyebrow="Asignación" title="¿A quién le toca la obra nueva?" />
          <FormField label="Sector de la obra nueva" className="mt-5">
            <Select
              value={sector}
              onChange={(event) => setSector(event.target.value)}
              options={[
                { value: "", label: "Elige un sector" },
                ...(sectors.data ?? []).map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          </FormField>
          <p className="mt-3 text-caption text-muted">
            Si uno tiene obras en ese sector y los demás ninguna, va para él. Si no, decide la carga
            semanal más baja. El CDE propone; la asignación la confirma el jefe del departamento.
          </p>
        </div>
        <div>
          {sector === "" ? (
            <p className="rounded-panel bg-canvas-sunken px-4 py-6 text-center text-sm text-muted">
              Elige un sector para ver la propuesta.
            </p>
          ) : suggestion.isLoading ? (
            <Skeleton className="h-32 rounded-panel" />
          ) : suggestion.error ? (
            <ErrorState
              error={suggestion.error}
              compact
              onRetry={() => void suggestion.refetch()}
            />
          ) : (
            <>
              <p className="rounded-panel bg-accent-soft px-4 py-3 text-sm font-semibold text-accent-strong">
                Le toca a: {chosen?.name ?? "—"}
              </p>
              <ul className="mt-4 space-y-3" aria-label="Carga de cada supervisor">
                {rows.map((s) => (
                  <li key={s.supervisor_id}>
                    <div className="flex justify-between gap-3 text-sm">
                      <span className={cn("text-ink", s.suggested && "font-semibold")}>
                        {s.name}
                      </span>
                      <span className="text-muted">
                        {s.works_in_sector} en el sector · carga{" "}
                        <b className="text-ink">{Number(s.weekly_load)}</b>
                      </span>
                    </div>
                    <div className="mt-1 h-2 rounded-full bg-canvas-sunken" aria-hidden>
                      <div
                        className={cn(
                          "h-full rounded-full",
                          s.suggested ? "bg-accent" : "bg-neutral",
                        )}
                        style={{ width: `${(Number(s.weekly_load) / maxLoad) * 100}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}
