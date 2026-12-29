import { CONTROL_INDICATORS, type ArquitecturaPanel, type ControlObrasPanel } from "@cde/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { formatIndicator, indicatorStatus } from "./api";
import { ArquitecturaPanelView } from "./ArquitecturaPanelView";
import { businessDaysOf, donutOption, supervisorVisitsOption, visitsBurnupOption } from "./charts";
import { ControlObrasPanelView } from "./ControlObrasPanelView";

const member = {
  works: 12,
  inspected: 9,
  weeklyLoad: 11,
  signPosted: 4,
  signNotPosted: 6,
  signUnchecked: 2,
  milestonesExecuted: 18,
  milestonesVerified: 6,
  findingsOpen: 5,
  findingsOverdue: 2,
  findingsResolved: 7,
  findingsCloseDays: 4.5,
  visits: 26,
  requestsOpen: 2,
  requestsOverdue: 1,
};

const panel: ControlObrasPanel = {
  generatedAt: "2026-11-21T12:00:00Z",
  scope: "departamento",
  supervisorName: null,
  team: [
    { ...member, name: "Insp. Ficticia Jefa", isHead: true, visitsGoal: 19 },
    { ...member, name: "Insp. Ficticia Uno", isHead: false, visitsGoal: 19, findingsOverdue: 0 },
  ],
  contractors: [
    {
      name: "Constructora Ficticia Norte",
      works: 3,
      inspections: 9,
      icc: 64,
      findingsOnTime: 50,
      cleanInspections: 78,
      signPosted: 67,
    },
    {
      name: "Constructora Ficticia Sur",
      works: 1,
      inspections: 0,
      icc: null,
      findingsOnTime: null,
      cleanInspections: null,
      signPosted: null,
    },
  ],
  iccFormula: {
    windowDays: 180,
    weights: { findingsOnTime: 50, cleanInspections: 30, sign: 20 },
  },
  portfolio: { activeWorks: 23, trafficLight: null },
  indicators: [
    { code: "I1", value: 61, goal: 60 },
    { code: "I2", value: 31, goal: 70 },
    { code: "I3", value: 4.2, goal: 10 },
    { code: "I4", value: 50, goal: 10 },
    { code: "I5", value: 64, goal: 85 },
    { code: "I6", value: 30, goal: 95 },
    { code: "I7", value: 104, goal: 100 },
    { code: "I8", value: 30, goal: 10 },
  ],
  breakdown: {
    coverage: { inspected: 14, notInspected: 9 },
    milestones: { verified: 11, unverified: 24 },
    findings: { openOnTime: 6, overdue: 3, resolved: 12 },
    sign: { posted: 6, notPosted: 14, unchecked: 3 },
  },
  visits: {
    month: "2026-11",
    businessDays: 21,
    businessDaysElapsed: 15,
    reported: 40,
    goalToDate: 38,
    goalMonth: 211,
    goalPerSupervisor: 19,
    bySupervisor: [{ name: "Insp. Ficticia Uno", visits: 26 }],
    daily: [
      { day: "2026-11-02", visits: 12 },
      { day: "2026-11-10", visits: 28 },
    ],
  },
  requests: {
    open: 4,
    overdue: 2,
    unassigned: 4,
    oldestDays: 9,
    averageDays: 7.3,
    byFollowUp: [{ name: null, open: 4 }],
  },
  capacity: {
    weeklyDemand: 193.2,
    weeklyCapacity: 48,
    loadPct: 402,
    supervisorsNeeded: 9,
    supervisorsAvailable: 2,
    deficit: 7,
    bySupervisor: [],
  },
  alerts: [
    { key: "licencias_vencidas", count: 3 },
    { key: "posibles_duplicados", count: null },
  ],
};

const arquitectura: ArquitecturaPanel = {
  generatedAt: "2026-11-21T12:00:00Z",
  indicators: [
    { code: "A1", value: 6.5, goal: 10 },
    { code: "A2", value: 71, goal: 60 },
  ],
  queue: {
    pending: 12,
    overdue: 5,
    reviewed90: 47,
    oldestDays: 19,
    byReviewer: [{ name: "Arq. Ficticia Dos", pending: 12, overdue: 5 }],
  },
  decisions: { approved: 40, returned: 6, rejected: 1 },
  weekly: [{ week: "2026-11-16", approved: 4, returned: 1 }],
  phases: [{ phase: "anteproyecto", projects: 8 }],
  disciplines: [{ name: "Eléctrica", pending: 3, overdue: 1 }],
};

/** Paneles completos con axe: tardan más que el límite por defecto con toda la suite en marcha. */
const HEAVY = 15_000;

describe("indicadores", () => {
  beforeEach(() => window.localStorage.clear());

  it("cumple según el sentido del indicador; sin valor o sin meta queda pendiente", () => {
    expect(indicatorStatus(CONTROL_INDICATORS.I1!, 61, 60)).toBe("ok");
    expect(indicatorStatus(CONTROL_INDICATORS.I1!, 23, 60)).toBe("bad");
    // «Días de cierre» y «vencidos»: mejor cuanto más bajo.
    expect(indicatorStatus(CONTROL_INDICATORS.I3!, 2.7, 10)).toBe("ok");
    expect(indicatorStatus(CONTROL_INDICATORS.I8!, 50, 10)).toBe("bad");
    expect(indicatorStatus(CONTROL_INDICATORS.I5!, null, 85)).toBe("pending");
    expect(formatIndicator(CONTROL_INDICATORS.I1!, 61)).toBe("61 %");
    expect(formatIndicator(CONTROL_INDICATORS.I3!, 4.2)).toBe("4.2");
  });

  it(
    "el jefe ve los ocho indicadores, su equipo, el ICC provisional y la asignación",
    async () => {
      mockApi({
        "/api/indicadores/control-obras": panel,
        "/api/kb/sectores": { sectors: [] },
      });
      const { container } = renderWithProviders(<ControlObrasPanelView />, {
        session: fakeSession(["control_obras"]),
      });
      const tiles = await screen.findByRole("list", { name: "Indicadores de Control de Obras" });
      expect(within(tiles).getAllByRole("listitem")).toHaveLength(8);
      // Cada indicador lleva su medidor con la meta; el ICC avisa que su fórmula es provisional.
      expect(within(tiles).getAllByRole("meter")).toHaveLength(8);
      expect(within(tiles).getByText("Fórmula provisional")).toBeInTheDocument();
      // Lo especial del jefe: el equipo de supervisores con sus cifras.
      const team = screen.getByRole("list", { name: "Equipo de supervisores" });
      expect(within(team).getAllByRole("listitem")).toHaveLength(2);
      expect(within(team).getByText("Jefe")).toBeInTheDocument();
      expect(screen.getByText("ICC por contratista")).toBeInTheDocument();
      // El contratista sin inspecciones no tiene ICC: se dice, no se inventa.
      expect(screen.getByText(/1 contratistas sin inspecciones/)).toBeInTheDocument();
      expect(screen.getByText(/hallazgos corregidos en plazo 50 %/)).toBeInTheDocument();
      expect(screen.getByText("¿A quién le toca la obra nueva?")).toBeInTheDocument();
      expect(within(tiles).getAllByText("Fuera de meta").length).toBeGreaterThan(0);
      expect(screen.getByText("Carga y capacidad")).toBeInTheDocument();
      expect(screen.getByText("402 %")).toBeInTheDocument();
      expect(screen.getByText(/Por encima/)).toBeInTheDocument();
      // La alerta sin definición no se muestra como cero: va aparte, «por definir».
      expect(screen.getByText("Posibles duplicados")).toBeInTheDocument();
      expect(await axeViolations(container)).toEqual([]);
    },
    HEAVY,
  );

  it(
    "el interruptor pasa de gráficos a lista con las mismas cifras y lo recuerda",
    async () => {
      mockApi({
        "/api/indicadores/control-obras": panel,
        "/api/kb/sectores": { sectors: [] },
      });
      const { container } = renderWithProviders(<ControlObrasPanelView />, {
        session: fakeSession(["control_obras"]),
      });
      await screen.findByRole("list", { name: "Indicadores de Control de Obras" });
      const view = screen.getByRole("group", { name: "Vista del panel de Control de Obras" });
      expect(within(view).getByRole("button", { name: "Gráficos" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await userEvent.click(within(view).getByRole("button", { name: "Lista" }));

      const table = screen.getByRole("table", { name: "Indicadores de Control de Obras" });
      // Cabecera más los ocho indicadores; ya no hay medidores ni tarjetas.
      expect(within(table).getAllByRole("row")).toHaveLength(9);
      expect(screen.queryByRole("meter")).not.toBeInTheDocument();
      expect(within(table).getByText("Fórmula provisional")).toBeInTheDocument();
      expect(screen.getByRole("table", { name: "Equipo de supervisores" })).toBeInTheDocument();
      const icc = screen.getByRole("table", { name: "ICC por contratista" });
      expect(within(icc).getByRole("row", { name: /Ficticia Sur/ })).toHaveTextContent("Sin datos");
      // Los desgloses de los pasteles se leen como tabla.
      const breakdown = screen.getByRole("table", { name: "Desglose de los indicadores" });
      expect(within(breakdown).getByRole("row", { name: /Hallazgos vencidos/ })).toHaveTextContent(
        "3",
      );
      expect(
        within(breakdown).getByRole("row", { name: /cartel sin comprobar/ }),
      ).toHaveTextContent("3");
      expect(screen.getByText("402 %")).toBeInTheDocument();
      expect(screen.getByText("Posibles duplicados")).toBeInTheDocument();
      expect(window.localStorage.getItem("cde.indicadores.vista")).toBe("lista");
      expect(await axeViolations(container)).toEqual([]);
    },
    HEAVY,
  );

  it(
    "un supervisor ve «Mis indicadores» sin equipo, sin reparto y sin asignar obras",
    async () => {
      mockApi({
        "/api/indicadores/control-obras": {
          ...panel,
          scope: "supervisor",
          supervisorName: "Insp. Ficticia Uno",
          team: null,
          requests: { ...panel.requests, unassigned: 0, byFollowUp: [] },
          capacity: { ...panel.capacity, supervisorsNeeded: null, deficit: null },
        },
        "/api/kb/sectores": { sectors: [] },
      });
      const { container } = renderWithProviders(<ControlObrasPanelView />, {
        session: fakeSession(["control_obras"]),
      });
      expect(await screen.findByRole("heading", { name: "Mis indicadores" })).toBeInTheDocument();
      expect(screen.getByText("23 obras a mi cargo")).toBeInTheDocument();
      expect(screen.getByText("Mis solicitudes sin cerrar")).toBeInTheDocument();
      expect(screen.queryByText("Equipo de supervisores")).not.toBeInTheDocument();
      expect(screen.queryByText("¿A quién le toca la obra nueva?")).not.toBeInTheDocument();
      expect(screen.queryByText("Carga y capacidad")).not.toBeInTheDocument();
      expect(screen.queryByText("Sin responsable")).not.toBeInTheDocument();
      expect(screen.getByText("ICC por contratista")).toBeInTheDocument();
      expect(await axeViolations(container)).toEqual([]);
    },
    HEAVY,
  );

  it(
    "el panel de Arquitectura se ve como gráficos o como lista",
    async () => {
      mockApi({ "/api/indicadores/arquitectura": arquitectura });
      const { container } = renderWithProviders(<ArquitecturaPanelView />, {
        session: fakeSession(["revision_tecnica"]),
      });
      const tiles = await screen.findByRole("list", { name: "Indicadores de Arquitectura" });
      expect(within(tiles).getAllByRole("meter")).toHaveLength(2);
      expect(screen.getByText("Resultado de los dictámenes")).toBeInTheDocument();
      expect(screen.getByText("Planos en cola")).toBeInTheDocument();
      expect(await axeViolations(container)).toEqual([]);

      await userEvent.click(screen.getByRole("button", { name: "Lista" }));
      const decisions = screen.getByRole("table", {
        name: "Dictámenes de los últimos 90 días por resultado",
      });
      expect(within(decisions).getByRole("row", { name: /Total/ })).toHaveTextContent("47");
      const queue = screen.getByRole("table", { name: "Planos en cola por revisor" });
      expect(within(queue).getByRole("row", { name: /Arq. Ficticia Dos/ })).toHaveTextContent("5");
      expect(await axeViolations(container)).toEqual([]);
    },
    HEAVY,
  );

  it("los pasteles suman el total y usan un color por sector, sin grises", () => {
    const option = donutOption(
      [
        { name: "Cerrados", value: 12, tone: "ok" },
        { name: "Abiertos en plazo", value: 6, tone: "warn" },
        { name: "Vencidos", value: 3, tone: "bad" },
      ],
      "hallazgos",
    ) as {
      title: { text: string };
      series: { data: { name: string; value: number; itemStyle: { color: string } }[] }[];
    };
    expect(option.title.text).toBe("21");
    const colors = option.series[0]!.data.map((slice) => slice.itemStyle.color);
    expect(new Set(colors).size).toBe(3);
    const bars = supervisorVisitsOption(panel.visits) as {
      series: { data: { value: number }[]; markLine: { data: { yAxis: number }[] } }[];
    };
    expect(bars.series[0]!.data[0]!.value).toBe(26);
    expect(bars.series[0]!.markLine.data[0]!.yAxis).toBe(19);
  });

  it("la curva de visitas acumula por día hábil y la meta termina en la meta del mes", () => {
    expect(businessDaysOf("2026-11")).toHaveLength(21);
    const option = visitsBurnupOption(panel.visits) as {
      series: { name: string; data: number[] }[];
    };
    const [actual, goal] = option.series;
    expect(actual!.data).toHaveLength(15);
    expect(actual!.data[0]).toBe(12);
    expect(actual!.data.at(-1)).toBe(40);
    expect(goal!.data.at(-1)).toBe(211);
  });
});
