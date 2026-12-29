// R4.2 / R4.3 · Paneles solares y mantenimiento por la misma vía (migración 0070).
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  DEMO_PROJECT,
  P,
  completeRegistration,
  freeOwnerLot,
  openTx,
  registerDoc,
} from "./works.helpers.mjs";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

const SPEC = "select * from app.save_panel_spec($1, $2::jsonb, $3)";
const SPEC_STATUS = "select app.panel_spec_status($1) as s";
const phaseOf = async (id) =>
  (await tx.one(P.admin, "select phase from public.projects where id = $1", [id])).phase;

/** Abre un trámite del tipo dado y lo autoriza con la carta aprobada por Arquitectura. */
async function authorized(type, title) {
  const lot = { id: await freeOwnerLot(tx, type) };
  const project = (
    await tx.one(
      P.owner,
      "select * from app.create_project($1, null, $2, $3, 'architect.demo@costasur.com')",
      [lot.id, title, type],
    )
  ).id;
  const { versionId } = await registerDoc(tx, P.architect, project, "autorizacion", "Carta");
  await tx.as(
    P.review,
    "select * from app.submit_workflow_review($1, $2, 'autorizacion', 'aprobado', 'ok')",
    [project, versionId],
  );
  return project;
}

const checks = (s) => Object.fromEntries(s.checks.map((c) => [c.key, c.result]));

describe("paneles solares: ficha de instalación (Manual §X.2)", () => {
  let project;

  it("en planos técnicos: sin ficha sometida la etapa no cierra", async () => {
    project = await authorized("paneles_solares", "Paneles del techo");
    assert.equal(await phaseOf(project), "planos_tecnicos");
    const missing = (await tx.one(P.review, "select app.stage_missing($1) as m", [project])).m;
    assert.ok(missing.includes("Falta la ficha de instalación de paneles"));
    const { s } = await tx.one(P.architect, SPEC_STATUS, [project]);
    assert.equal(s.separation_max_cm, 10);
    assert.equal(checks(s).roof_type, "falta_dato");
    assert.equal(s.can_edit, true, "quien tramita la llena");
    assert.equal((await tx.one(P.review, SPEC_STATUS, [project])).s.can_edit, false);
  });

  it("quién la llena y qué valida", async () => {
    await tx.expectError(P.legal, SPEC, [project, "{}", false], "42501");
    await tx.expectError(P.architect, SPEC, [DEMO_PROJECT, "{}", false], "CDE01"); // no es de paneles
    await tx.expectError(P.architect, SPEC, [project, '{"roof_type":"curvo"}', false], "22023");
    await tx.expectError(P.architect, SPEC, [project, '{"roof_type":"inclinado"}', true], "CDE01");
    const draft = await tx.one(P.architect, SPEC, [
      project,
      '{"roof_type":"inclinado","x":1}',
      false,
    ]);
    assert.deepEqual(draft.data, { roof_type: "inclinado" }, "solo claves conocidas");
    assert.equal(draft.submitted_at, null);
  });

  it("techo inclinado: fuera de norma avisa y se somete (G1)", async () => {
    const data = {
      roof_type: "inclinado",
      panel_count: 12,
      capacity_kwp: 6.6,
      same_slope: true,
      separation_cm: 12,
      centered: true,
      reaches_eaves: false,
      black_with_frame: true,
      rails_protrude: false,
      wiring_hidden: false,
      equipment_hidden: true,
    };
    const row = await tx.one(P.architect, SPEC, [project, JSON.stringify(data), true]);
    assert.ok(row.submitted_at);
    const { s } = await tx.one(P.electrica, SPEC_STATUS, [project]);
    const c = checks(s);
    assert.equal(c.separation_cm, "aviso", "12 cm > 10 cm (I4)");
    assert.equal(c.wiring_hidden, "aviso");
    assert.equal(c.reaches_eaves, "cumple");
    assert.equal(c.same_slope, "cumple");
    const missing = (await tx.one(P.review, "select app.stage_missing($1) as m", [project])).m;
    assert.ok(!missing.includes("Falta la ficha de instalación de paneles"));
  });

  it("techo plano: antepecho de 25 cm como máximo y paneles ocultos tras él", async () => {
    const data = {
      roof_type: "plano",
      panel_count: 8,
      capacity_kwp: 4.4,
      parapet_cm: 30,
      hidden_by_parapet: false,
      centered: true,
      aligned_continuous: true,
      rails_protrude: false,
      wiring_hidden: true,
      equipment_hidden: true,
    };
    await tx.as(P.architect, SPEC, [project, JSON.stringify(data), true]);
    const { s } = await tx.one(P.architect, SPEC_STATUS, [project]);
    const c = checks(s);
    assert.equal(c.parapet_cm, "aviso");
    assert.equal(c.hidden_by_parapet, "aviso");
    assert.equal(c.aligned_continuous, "cumple");
    assert.equal(c.separation_cm, undefined, "la separación es del techo inclinado");
  });
});

describe("mantenimiento: licencia corta y alerta de alcance", () => {
  let project;

  it("el alcance lo valida Control de Obras solo en la vía de registro", async () => {
    await tx.expectError(
      P.control,
      "select * from app.record_registration_check($1, 'alcance', null, null)",
      [DEMO_PROJECT],
      "CDE01",
    );
  });

  it("si el alcance crece, Control alerta: la obra se paraliza y se pide el trámite mayor", async () => {
    project = await authorized("mantenimiento", "Mantenimiento con alerta");
    await tx.as(
      P.owner,
      "select * from app.authorize_contractor($1, 'contractor.demo@costasur.com')",
      [project],
    );
    await completeRegistration(tx, project);
    const license = await tx.one(P.control, "select * from app.issue_works_license($1)", [project]);
    const months = await tx.one(
      P.admin,
      "select expires_at = (current_date + interval '3 months')::date as ok from public.licenses where id = $1",
      [license.id],
    );
    assert.equal(months.ok, true, "licencia corta de mantenimiento");

    const FLAG = "select * from app.flag_scope_growth($1, $2)";
    await tx.expectError(P.owner, FLAG, [project, "Muros demolidos"], "42501");
    await tx.expectError(P.control, FLAG, [DEMO_PROJECT, "Muros demolidos"], "CDE01");
    await tx.expectError(P.control, FLAG, [project, " "], "CDE01");
    await tx.as(P.control, FLAG, [project, "Se demolieron muros interiores"]);
    const status = await tx.one(
      P.admin,
      "select operational_status from public.projects where id = $1",
      [project],
    );
    assert.equal(status.operational_status, "paralizada");
    const mod = (await tx.one(P.owner, "select app.modification_status($1) as s", [project])).s;
    assert.equal(mod.scope_alert.note, "Se demolieron muros interiores");
    assert.equal(mod.can_escalate, true);
    await tx.expectError(P.control, FLAG, [project, "Otra vez"], "CDE01");
    // Paralizada: ni cierre ni prórroga hasta cambiar a trámite mayor (0072).
    await tx.expectError(P.contractor, "select * from app.request_closure($1)", [project], "CDE01");
    await tx.expectError(
      P.contractor,
      "select * from app.request_license_extension($1, current_date + 200, 'Más tiempo', null)",
      [project],
      "CDE01",
    );

    await tx.as(
      P.owner,
      // 0085: la limpieza de un solar pasa a obra nueva.
      "select * from app.escalate_to_major($1, 'obra_nueva', 'Ampliar alcance')",
      [project],
    );
    const after = (await tx.one(P.owner, "select app.modification_status($1) as s", [project])).s;
    assert.equal(after.scope_alert, null, "la alerta se resuelve con el trámite mayor");
  });
});
