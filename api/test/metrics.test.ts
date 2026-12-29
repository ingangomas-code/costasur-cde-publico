// GET /api/metrics/overview: conteos y avance físico según lo que ve cada rol.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { MetricsOverview } from "@cde/shared";
import { P, adminQuery, openHarness, type Harness } from "./projects.harness.js";

let h: Harness;

before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

const overview = async (user: string) => {
  const res = await h.call(user, "GET", "/api/metrics/overview");
  assert.equal(res.statusCode, 200, user);
  return res.body.overview as MetricsOverview;
};

describe("GET /api/metrics/overview", () => {
  it("401 sin sesión; 403 para el propietario (no tiene panel)", async () => {
    assert.equal((await h.call(null, "GET", "/api/metrics/overview")).statusCode, 401);
    assert.equal((await h.call(P.owner, "GET", "/api/metrics/overview")).statusCode, 403);
  });

  it("Administración ve todo el inventario, los expedientes por fase y los pendientes", async () => {
    const o = await overview(P.admin);
    // Con el inventario poblado (seed 03) lo esperado se calcula en la BD con los mismos criterios.
    const [db] = await adminQuery<{
      properties: number;
      by_type: Record<string, number>;
      by_build: Record<string, number>;
      projects: number;
      by_phase: Record<string, number>;
      active: number;
      avg: number;
    }>(
      h,
      `select (select count(*)::int from public.properties) as properties,
              (select jsonb_object_agg(property_type, n) from (select property_type, count(*)::int n
                 from public.properties group by 1) t) as by_type,
              (select jsonb_object_agg(build_status, n) from (select build_status, count(*)::int n
                 from public.properties group by 1) t) as by_build,
              (select count(*)::int from public.projects) as projects,
              (select jsonb_object_agg(phase, n) from (select phase, count(*)::int n
                 from public.projects group by 1) t) as by_phase,
              (select count(*)::int from public.projects where phase = 'obra_activa') as active,
              (select round(avg(progress_percent), 1)::float8 from public.projects
                where phase = 'obra_activa') as avg`,
    );
    assert.ok(db);
    assert.ok(db.properties > 700, "el CDE nace poblado (R1.2)");
    assert.equal(o.properties.total, db.properties);
    assert.deepEqual(o.properties.byType, db.by_type);
    assert.deepEqual(o.properties.byBuildStatus, db.by_build);
    assert.equal(o.projects.total, db.projects);
    assert.deepEqual(o.projects.byPhase, db.by_phase);
    assert.equal(o.works.active, db.active);
    assert.equal(o.works.averagePhysicalProgress, db.avg);
    const [incidents] = await adminQuery<{ n: number }>(
      h,
      "select count(*)::int as n from public.incidents where status in ('open', 'in_progress')",
    );
    assert.equal(o.incidents.open, incidents?.n);
    const [requests] = await adminQuery<{ n: number }>(
      h,
      "select count(*)::int as n from public.contractor_requests where status in ('submitted', 'in_review')",
    );
    assert.equal(o.contractorRequests.pending, requests?.n);
  });

  it("el contratista solo cuenta lo de su expediente", async () => {
    const o = await overview(P.contractor);
    assert.equal(o.properties.total, 1);
    assert.equal(o.projects.total, 1);
    assert.equal(o.contractorProjectRequests.pending, 0);
  });

  it("Gobernanza ve expedientes pero no la información interna de obra", async () => {
    const o = await overview(P.gobernanza);
    const [all] = await adminQuery<{ n: number }>(
      h,
      "select count(*)::int as n from public.projects",
    );
    assert.equal(o.projects.total, all?.n);
    assert.equal(o.incidents.open, 0);
    assert.equal(o.contractorRequests.pending, 0);
  });

  it("refleja cambios: nueva bitácora sube el avance medio", async () => {
    await h.call(
      P.contractor,
      "POST",
      "/api/projects/b0000000-0000-4000-8000-000000000001/logbook",
      {
        progressPercent: 50,
        title: "Avance",
        description: "Cubierta.",
      },
    );
    await h.db.query("select set_config('app.user_id', $1, true)", [P.control]);
    const { rows } = await h.db.query<{ avg: number }>(
      `select round(avg(progress_percent), 1)::float8 as avg from public.projects
        where phase = 'obra_activa'`,
    );
    const demo = await adminQuery<{ progress_percent: string }>(
      h,
      "select progress_percent from public.projects where project_code = 'CDE-DEMO-001'",
    );
    assert.equal(Number(demo[0]?.progress_percent), 50);
    assert.equal((await overview(P.control)).works.averagePhysicalProgress, rows[0]?.avg);
  });

  it("no expone ningún dato financiero", async () => {
    const text = JSON.stringify(await overview(P.admin)).toLowerCase();
    for (const word of ["cost", "budget", "presupuesto", "cash", "financ"]) {
      assert.ok(!text.includes(word), word);
    }
  });
});

describe("GET /api/metrics/progress-history", () => {
  type Series = { projectCode: string; points: { date: string; progress: number }[] };
  const history = async (user: string, query = "") => {
    const res = await h.call(user, "GET", `/api/metrics/progress-history${query}`);
    assert.equal(res.statusCode, 200, user);
    return res.body.series as Series[];
  };

  it("401 sin sesión, 403 al propietario y 400 con límite inválido", async () => {
    assert.equal((await h.call(null, "GET", "/api/metrics/progress-history")).statusCode, 401);
    assert.equal((await h.call(P.owner, "GET", "/api/metrics/progress-history")).statusCode, 403);
    assert.equal(
      (await h.call(P.admin, "GET", "/api/metrics/progress-history?limit=0")).statusCode,
      400,
    );
  });

  it("curva acumulada de la bitácora de CDE-DEMO-001, en orden de fecha", async () => {
    const demo = (await history(P.control)).find((s) => s.projectCode === "CDE-DEMO-001");
    assert.ok(demo, "CDE-DEMO-001 tiene bitácora");
    const dates = demo.points.map((p) => p.date);
    assert.deepEqual(dates, [...dates].sort());
    assert.ok(dates.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
    const values = demo.points.map((p) => p.progress);
    assert.ok(
      values.every((v, i) => i === 0 || v >= values[i - 1]!),
      "nunca decrece",
    );
    assert.ok(values.includes(12) && values.includes(38));
  });

  it("el contratista solo ve la curva de su obra; Gobernanza ninguna (no ve la bitácora)", async () => {
    const own = await history(P.contractor);
    assert.deepEqual(
      own.map((s) => s.projectCode),
      ["CDE-DEMO-001"],
    );
    assert.deepEqual(await history(P.gobernanza), []);
  });
});
