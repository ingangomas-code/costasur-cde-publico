// Indicadores de los departamentos (migración 0055): hitos, panel y asignación de supervisor.
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { DEMO_PROJECT, P, openTx } from "./works.helpers.mjs";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

describe("hitos de la obra", () => {
  it("el contratista declara el hito y Control de Obras lo verifica con una inspección realizada", async () => {
    const reported = await tx.one(
      P.contractor,
      "select * from app.report_milestone($1, 'zapata', current_date - 2)",
      [DEMO_PROJECT],
    );
    assert.equal(reported.verified_at, null);
    const inspection = await tx.one(
      P.control,
      "select id from public.inspections where project_id = $1 and status = 'completed' limit 1",
      [DEMO_PROJECT],
    );
    const verified = await tx.one(
      P.control,
      "select * from app.verify_milestone($1, 'zapata', $2)",
      [DEMO_PROJECT, inspection.id],
    );
    assert.ok(verified.verified_at);
    assert.equal(verified.verified_inspection_id, inspection.id);
  });

  it("el propietario no declara hitos; el contratista no los verifica; fecha futura no vale", async () => {
    await tx.expectError(
      P.owner,
      "select app.report_milestone($1, 'losas', current_date)",
      [DEMO_PROJECT],
      "42501",
    );
    await tx.expectError(
      P.contractor,
      "select app.report_milestone($1, 'losas', current_date + 3)",
      [DEMO_PROJECT],
      "CDE01",
    );
    await tx.as(P.contractor, "select app.report_milestone($1, 'losas', current_date)", [
      DEMO_PROJECT,
    ]);
    const inspection = await tx.one(
      P.control,
      "select id from public.inspections where project_id = $1 and status = 'completed' limit 1",
      [DEMO_PROJECT],
    );
    await tx.expectError(
      P.contractor,
      "select app.verify_milestone($1, 'losas', $2)",
      [DEMO_PROJECT, inspection.id],
      "42501",
    );
  });
});

/** Un supervisor de Control de Obras que no es el jefe del departamento. */
async function otherSupervisor() {
  const row = await tx.one(
    P.admin,
    `select ur.user_id as id from public.user_roles ur
      where ur.role_key = 'control_obras' and ur.is_active
        and ur.user_id <> (select head_id from public.departments where slug = 'control_obras')
      order by ur.user_id limit 1`,
  );
  return row.id;
}

describe("jefe de departamento", () => {
  it("la persona demo de Control de Obras es la jefa; los demás supervisores no", async () => {
    const head = await tx.one(P.control, "select app.is_department_head('control_obras') as ok");
    assert.equal(head.ok, true);
    const other = await otherSupervisor();
    const no = await tx.one(other, "select app.is_department_head('control_obras') as ok");
    assert.equal(no.ok, false);
  });

  it("solo Administración General nombra al jefe, y debe tener el rol del departamento", async () => {
    const other = await otherSupervisor();
    await tx.expectError(
      P.control,
      "select app.set_department_head('control_obras', $1)",
      [other],
      "42501",
    );
    await tx.expectError(
      P.admin,
      "select app.set_department_head('control_obras', $1)",
      [P.architect],
      "CDE01",
    );
    await tx.as(P.admin, "select app.set_department_head('control_obras', $1)", [other]);
    const now = await tx.one(other, "select app.is_department_head('control_obras') as ok");
    assert.equal(now.ok, true);
    await tx.as(P.admin, "select app.set_department_head('control_obras', $1)", [P.control]);
  });
});

describe("paneles", () => {
  it("Control de Obras y Administración ven el panel; Arquitectura y Gobernanza no", async () => {
    for (const user of [P.control, P.admin, await otherSupervisor()]) {
      const row = await tx.one(user, "select app.control_obras_panel() as panel");
      assert.equal(row.panel.indicators.length, 8);
    }
    for (const user of [P.review, P.gobernanza, P.owner]) {
      await tx.expectError(user, "select app.control_obras_panel()", [], "42501");
    }
  });

  it("Arquitectura y Administración ven el suyo; Control de Obras no", async () => {
    for (const user of [P.review, P.admin]) {
      const row = await tx.one(user, "select app.arquitectura_panel() as panel");
      assert.equal(row.panel.indicators.length, 7);
    }
    await tx.expectError(P.control, "select app.arquitectura_panel()", [], "42501");
  });

  it("el jefe y Administración ven el departamento y el equipo; un supervisor, solo lo suyo", async () => {
    const dept = (await tx.one(P.control, "select app.control_obras_panel() as p")).p;
    assert.equal(dept.scope, "departamento");
    assert.equal(dept.team.length, dept.capacity.supervisorsAvailable);
    assert.equal(dept.team.filter((s) => s.isHead).length, 1);
    // El equipo suma la cartera completa (las obras sin supervisor no son de nadie).
    const unassigned = dept.alerts.find((a) => a.key === "obras_sin_responsable").count;
    const teamWorks = dept.team.reduce((total, s) => total + s.works, 0);
    assert.equal(teamWorks + unassigned, dept.portfolio.activeWorks);
    const admin = (await tx.one(P.admin, "select app.control_obras_panel() as p")).p;
    assert.equal(admin.scope, "departamento");

    const other = await otherSupervisor();
    const mine = (await tx.one(other, "select app.control_obras_panel() as p")).p;
    assert.equal(mine.scope, "supervisor");
    assert.equal(mine.team, null);
    const me = dept.team.find((s) => s.name === mine.supervisorName);
    assert.ok(me, "el supervisor está en el equipo del jefe");
    // Mismas cifras: su panel y su fila del equipo salen de la misma definición.
    assert.equal(mine.portfolio.activeWorks, me.works);
    assert.equal(mine.visits.reported, me.visits);
    assert.equal(mine.breakdown.findings.overdue, me.findingsOverdue);
    assert.equal(mine.requests.unassigned, 0);
    assert.deepEqual(mine.requests.byFollowUp, []);
    assert.equal(mine.capacity.deficit, null);
    assert.equal(
      mine.alerts.some((a) => a.key === "obras_sin_responsable"),
      false,
      "el reparto no es del supervisor",
    );
    assert.deepEqual(
      mine.visits.bySupervisor.map((s) => s.name),
      [mine.supervisorName],
    );
  });

  it("ICC provisional: 0–100, sin inspecciones no hay ICC, e I5 es el promedio", async () => {
    const panel = (await tx.one(P.admin, "select app.control_obras_panel() as p")).p;
    assert.ok(panel.contractors.length > 0);
    for (const c of panel.contractors) {
      if (c.inspections === 0) assert.equal(c.icc, null, c.name);
      else assert.ok(c.icc >= 0 && c.icc <= 100, c.name);
    }
    const measured = panel.contractors.filter((c) => c.icc !== null).map((c) => c.icc);
    const i5 = panel.indicators.find((i) => i.code === "I5").value;
    assert.equal(i5, Math.round(measured.reduce((t, v) => t + v, 0) / measured.length));
    // Del más bajo al más alto: a quién citar primero.
    assert.deepEqual(
      measured,
      [...measured].sort((a, b) => a - b),
    );
  });

  it("un hallazgo nuevo cuenta como abierto y todavía no como vencido (tiene plazo)", async () => {
    const before = (await tx.one(P.control, "select app.control_obras_panel() as p")).p;
    const count = (panel, key) => panel.alerts.find((a) => a.key === key).count;
    await tx.as(
      P.control,
      "select app.report_incident($1, 'medium', 'Verja fuera de norma', 'Juntas de más de 7 cm')",
      [DEMO_PROJECT],
    );
    const mid = (await tx.one(P.control, "select app.control_obras_panel() as p")).p;
    assert.equal(count(mid, "hallazgos_abiertos"), count(before, "hallazgos_abiertos") + 1);
    assert.equal(count(mid, "hallazgos_vencidos"), count(before, "hallazgos_vencidos"));
  });
});

describe("¿a quién le toca la obra nueva?", () => {
  it("propone exactamente un supervisor; sin obras en el sector decide la carga más baja", async () => {
    const { rows } = await tx.as(
      P.control,
      "select * from app.suggest_supervisor('vista-lagos') order by weekly_load, name",
    );
    assert.equal(rows.filter((r) => r.suggested).length, 1);
    const withWorks = rows.filter((r) => r.works_in_sector > 0);
    if (withWorks.length === 1) assert.equal(withWorks[0].suggested, true);
    else assert.equal(rows[0].suggested, true);
    // Repartir obras es del jefe: los demás supervisores no.
    for (const user of [P.architect, await otherSupervisor()]) {
      await tx.expectError(
        user,
        "select * from app.suggest_supervisor('vista-lagos')",
        [],
        "42501",
      );
    }
  });
});
