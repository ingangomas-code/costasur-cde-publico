import type { ContractorIcc, IccFormula, TeamMember } from "@cde/shared";
import { useMemo } from "react";
import { cn, EChart } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { iccOption } from "./charts";
import { DataTable } from "./IndicatorTable";
import { Card } from "./parts";
import type { PanelView } from "./ViewSwitch";

const pct = (part: number, total: number) => (total > 0 ? Math.round((100 * part) / total) : null);

/** Cifra pequeña de la tarjeta de un supervisor; en rojo solo si hay algo que atender. */
function Count({ label, value, alert }: { label: string; value: number; alert?: boolean }) {
  return (
    <div className="rounded-lg bg-canvas-sunken px-3 py-2">
      <dt className="text-caption leading-tight text-muted">{label}</dt>
      <dd
        className={cn(
          "mt-0.5 text-lg font-semibold",
          alert && value > 0 ? "text-danger" : "text-ink",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

/** Barra de avance con su cifra; el color dice si llega a la meta. */
function Meter({
  label,
  value,
  goal,
  text,
}: {
  label: string;
  value: number;
  goal: number;
  text: string;
}) {
  const ok = value >= goal;
  return (
    <div>
      <div className="flex justify-between gap-3 text-xs">
        <span className="text-muted">{label}</span>
        <span className="font-semibold text-ink">{text}</span>
      </div>
      <div
        role="meter"
        aria-label={`${label}: ${text}`}
        aria-valuemin={0}
        aria-valuemax={Math.max(goal, value, 1)}
        aria-valuenow={value}
        className="mt-1.5 h-1.5 rounded-full bg-line"
      >
        <div
          className={cn("h-full rounded-full", ok ? "bg-accent-mid" : "bg-subtle")}
          style={{ width: `${Math.min(100, (value / Math.max(goal, 1)) * 100)}%` }}
        />
      </div>
    </div>
  );
}

/**
 * Lo que solo ve el jefe de Control de Obras (y Administración General): cada supervisor con
 * sus mismas cifras, para comparar el trabajo del equipo y repartir obras y solicitudes.
 */
export function TeamCard({ team, view }: { team: TeamMember[]; view: PanelView }) {
  return (
    <Card>
      <SectionTitle
        eyebrow="Solo el jefe del departamento"
        title="Equipo de supervisores"
        aside={<span className="text-caption text-muted">{team.length} supervisores</span>}
      />
      {view === "lista" ? (
        <div className="mt-4">
          <DataTable
            caption="Equipo de supervisores"
            columns={[
              "Supervisor",
              "Obras",
              "Carga semanal",
              "Visitas / meta",
              "Cobertura",
              "Hallazgos vencidos",
              "Hitos sin verificar",
              "Solicitudes vencidas",
              "Obras sin cartel",
            ]}
            rows={team.map((s) => [
              s.isHead ? `${s.name} (jefe)` : s.name,
              s.works,
              s.weeklyLoad,
              `${s.visits} / ${s.visitsGoal ?? "—"}`,
              `${pct(s.inspected, s.works) ?? "—"} %`,
              s.findingsOverdue,
              s.milestonesExecuted - s.milestonesVerified,
              s.requestsOverdue,
              s.signNotPosted,
            ])}
          />
        </div>
      ) : (
        <ul className="mt-5 grid gap-4 lg:grid-cols-2" aria-label="Equipo de supervisores">
          {team.map((s) => {
            const coverage = pct(s.inspected, s.works);
            return (
              <li key={s.name} className="rounded-panel border border-line p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink">{s.name}</p>
                    <p className="text-caption text-muted">
                      {s.works} obras · carga {s.weeklyLoad} visitas por semana
                    </p>
                  </div>
                  {s.isHead && (
                    <span className="rounded-full bg-accent-soft px-2.5 py-1 text-caption font-semibold text-accent-strong">
                      Jefe
                    </span>
                  )}
                </div>
                <div className="mt-4 space-y-3">
                  <Meter
                    label="Visitas del mes"
                    value={s.visits}
                    goal={s.visitsGoal ?? 0}
                    text={`${s.visits} de ${s.visitsGoal ?? "—"}`}
                  />
                  <Meter
                    label="Obras con inspección"
                    value={coverage ?? 0}
                    goal={60}
                    text={coverage === null ? "—" : `${coverage} %`}
                  />
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Count label="Hallazgos vencidos" value={s.findingsOverdue} alert />
                  <Count
                    label="Hitos sin verificar"
                    value={s.milestonesExecuted - s.milestonesVerified}
                    alert
                  />
                  <Count label="Solicitudes vencidas" value={s.requestsOverdue} alert />
                  <Count label="Obras sin cartel" value={s.signNotPosted} alert />
                </dl>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-4 text-caption text-muted">
        La meta de visitas de cada supervisor es su parte de la meta del equipo a la fecha. La
        cobertura se compara con la meta del departamento (60 %).
      </p>
    </Card>
  );
}

/** Texto de la fórmula provisional del ICC, con los pesos que hay en la configuración. */
function formulaText(formula: IccFormula | null) {
  if (!formula) return "Fórmula provisional del CDE.";
  const w = formula.weights;
  return (
    `Fórmula provisional del CDE, a confirmar con el jefe del departamento: hallazgos ` +
    `corregidos en plazo ${w.findingsOnTime} %, inspecciones sin hallazgo ${w.cleanInspections} %, ` +
    `cartel de obra ${w.sign} %, en los últimos ${formula.windowDays} días.`
  );
}

const MAX_BARS = 12;

/** ICC de los contratistas: a quién citar, a quién exigir garantía, a quién reconocer. */
export function ContractorsCard({
  contractors,
  formula,
  goal,
  view,
}: {
  contractors: ContractorIcc[];
  formula: IccFormula | null;
  goal: number | null;
  view: PanelView;
}) {
  const measured = useMemo(() => contractors.filter((c) => c.icc !== null), [contractors]);
  const shown = useMemo(() => measured.slice(0, MAX_BARS), [measured]);
  const option = useMemo(() => iccOption(shown, goal), [shown, goal]);
  const unmeasured = contractors.length - measured.length;
  const below = goal === null ? 0 : measured.filter((c) => (c.icc ?? 0) < goal).length;
  const cell = (value: number | null) => (value === null ? "—" : `${value} %`);
  return (
    <Card>
      <SectionTitle
        eyebrow="I5 · Contratistas"
        title="ICC por contratista"
        aside={
          <span className="rounded-full bg-warning-soft px-2.5 py-1 text-caption font-semibold text-warning">
            Provisional
          </span>
        }
      />
      <p className="mt-2 text-sm text-muted">
        {measured.length} contratistas medidos
        {goal !== null && (
          <>
            {" · "}
            <b className={below > 0 ? "text-danger" : "text-ink"}>{below}</b> bajo la meta de {goal}{" "}
            puntos
          </>
        )}
      </p>
      {contractors.length === 0 ? (
        <p className="mt-6 text-sm text-muted">No hay contratistas con obra en ejecución.</p>
      ) : view === "lista" ? (
        <div className="mt-4">
          <DataTable
            caption="ICC por contratista"
            columns={[
              "Contratista",
              "Obras",
              "ICC",
              "Hallazgos en plazo",
              "Inspecciones sin hallazgo",
              "Cartel",
            ]}
            rows={contractors.map((c) => [
              c.name,
              c.works,
              c.icc ?? "Sin datos",
              cell(c.findingsOnTime),
              cell(c.cleanInspections),
              cell(c.signPosted),
            ])}
          />
        </div>
      ) : (
        <>
          <EChart
            className="mt-2"
            height={Math.max(160, shown.length * 34 + 50)}
            option={option}
            ariaLabel={`ICC por contratista, del más bajo al más alto: ${shown.map((c) => `${c.name} ${c.icc}`).join(", ")}`}
          />
          {measured.length > MAX_BARS && (
            <p className="mt-2 text-caption text-muted">
              Se muestran los {MAX_BARS} más bajos; la vista de lista los trae todos.
            </p>
          )}
        </>
      )}
      {unmeasured > 0 && (
        <p className="mt-2 text-caption text-muted">
          {unmeasured} contratistas sin inspecciones en el periodo: no tienen ICC, no se inventa.
        </p>
      )}
      <p className="mt-3 text-caption text-muted">{formulaText(formula)}</p>
    </Card>
  );
}
