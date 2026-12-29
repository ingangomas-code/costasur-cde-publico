// /api/indicadores: paneles de Control de Obras y de Arquitectura (migración 0055).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { ArquitecturaPanel, ControlObrasPanel } from "@cde/shared";
import { P, openHarness, otherSupervisorOf, type Harness } from "./projects.harness.js";

let h: Harness;
before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

describe("GET /api/indicadores/control-obras", () => {
  const url = "/api/indicadores/control-obras";

  it("401 sin sesión; lo ven Administración y Control de Obras; 403 el resto", async () => {
    assert.equal((await h.call(null, "GET", url)).statusCode, 401);
    for (const user of [P.admin, P.control]) {
      assert.equal((await h.call(user, "GET", url)).statusCode, 200, user);
    }
    for (const user of [P.owner, P.architect, P.contractor, P.review, P.gobernanza]) {
      assert.equal((await h.call(user, "GET", url)).statusCode, 403, user);
    }
  });

  it("los ocho indicadores con su meta; ICC con fórmula provisional y sus pesos", async () => {
    const panel = (await h.call(P.admin, "GET", url)).body as unknown as ControlObrasPanel;
    assert.deepEqual(
      panel.indicators.map((i) => i.code),
      ["I1", "I2", "I3", "I4", "I5", "I6", "I7", "I8"],
    );
    const by = Object.fromEntries(panel.indicators.map((i) => [i.code, i]));
    assert.ok(typeof by.I5?.value === "number" && by.I5.value >= 0 && by.I5.value <= 100);
    assert.deepEqual(panel.iccFormula, {
      windowDays: 180,
      weights: { findingsOnTime: 50, cleanInspections: 30, sign: 20 },
    });
    assert.equal(panel.scope, "departamento");
    assert.ok(panel.team && panel.team.length >= 2);
    assert.equal(by.I1?.goal, 60);
    assert.equal(by.I6?.goal, 95);
    for (const code of ["I1", "I2", "I4", "I6", "I8"]) {
      const value = by[code]?.value;
      assert.ok(value !== null && value !== undefined && value >= 0 && value <= 100, code);
    }
    assert.equal(panel.portfolio.trafficLight, null);
  });

  it("visitas, solicitudes y capacidad cuadran con sus fórmulas", async () => {
    const panel = (await h.call(P.control, "GET", url)).body as unknown as ControlObrasPanel;
    const { visits, capacity, requests } = panel;
    assert.equal(visits.goalMonth, Math.round((capacity.weeklyCapacity * visits.businessDays) / 5));
    assert.equal(visits.bySupervisor.reduce((t, s) => t + s.visits, 0) <= visits.reported, true);
    assert.equal(capacity.weeklyCapacity, capacity.supervisorsAvailable * 24);
    const load = capacity.bySupervisor.reduce((t, s) => t + s.weeklyLoad, 0);
    assert.ok(Math.abs(load - capacity.weeklyDemand) < 0.2 || load <= capacity.weeklyDemand);
    assert.equal(
      requests.byFollowUp.reduce((t, r) => t + r.open, 0),
      requests.open,
    );
    assert.equal(requests.byFollowUp.find((r) => r.name === null)?.open ?? 0, requests.unassigned);
  });

  it("las alertas sin definición llegan como null, no como cero", async () => {
    const panel = (await h.call(P.admin, "GET", url)).body as unknown as ControlObrasPanel;
    const by = Object.fromEntries(panel.alerts.map((a) => [a.key, a.count]));
    assert.equal(by.posibles_duplicados, null);
    assert.equal(by.obras_sin_zona_ruteo, null);
    assert.equal(typeof by.licencias_vencidas, "number");
    assert.equal(typeof by.hallazgos_abiertos, "number");
  });

  it("no expone datos de propietarios", async () => {
    const text = JSON.stringify((await h.call(P.admin, "GET", url)).body);
    assert.doesNotMatch(text, /@propietarios\.test|owner_user_id/);
  });
});

describe("GET /api/indicadores/control-obras/asignacion", () => {
  it("propone un solo supervisor para el sector; 400 sin sector; 403 al arquitecto", async () => {
    const url = "/api/indicadores/control-obras/asignacion";
    const res = await h.call(P.control, "GET", `${url}?sector=los-limones`);
    assert.equal(res.statusCode, 200);
    const rows = res.body.suggestions as { suggested: boolean; weekly_load: string }[];
    assert.ok(rows.length >= 2);
    assert.equal(rows.filter((r) => r.suggested).length, 1);
    assert.equal((await h.call(P.control, "GET", url)).statusCode, 400);
    assert.equal((await h.call(P.architect, "GET", `${url}?sector=los-limones`)).statusCode, 403);
  });
});

describe("panel de un supervisor que no es el jefe", () => {
  it("ve sus obras sin el equipo, y no reparte obras (403 en la asignación)", async () => {
    const other = await otherSupervisorOf(h);
    const panel = (await h.call(other, "GET", "/api/indicadores/control-obras"))
      .body as unknown as ControlObrasPanel;
    assert.equal(panel.scope, "supervisor");
    assert.equal(panel.team, null);
    assert.ok(panel.supervisorName);
    const url = "/api/indicadores/control-obras/asignacion?sector=los-limones";
    assert.equal((await h.call(other, "GET", url)).statusCode, 403);
  });
});

describe("GET /api/indicadores/arquitectura", () => {
  const url = "/api/indicadores/arquitectura";

  it("lo ven Administración y Arquitectura; 403 Control de Obras y el arquitecto externo", async () => {
    for (const user of [P.admin, P.review]) {
      assert.equal((await h.call(user, "GET", url)).statusCode, 200, user);
    }
    for (const user of [P.control, P.architect, P.owner]) {
      assert.equal((await h.call(user, "GET", url)).statusCode, 403, user);
    }
  });

  it("cola, revisores, fases y disciplinas; A6 medido (R2.3) y A7 pendiente de R2", async () => {
    const panel = (await h.call(P.review, "GET", url)).body as unknown as ArquitecturaPanel;
    const by = Object.fromEntries(panel.indicators.map((i) => [i.code, i]));
    assert.ok(typeof by.A6?.value === "number" && by.A6.value >= 0);
    assert.equal(by.A6?.goal, 21);
    assert.equal(by.A7?.value, null);
    assert.equal(by.A1?.goal, 10);
    assert.ok(panel.queue.pending > 0 && panel.queue.overdue <= panel.queue.pending);
    assert.equal(
      panel.queue.byReviewer.reduce((t, r) => t + r.pending, 0),
      panel.queue.pending,
    );
    assert.ok(panel.phases.some((p) => p.phase === "anteproyecto"));
  });
});
