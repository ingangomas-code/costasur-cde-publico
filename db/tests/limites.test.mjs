// R4.4 · Punto de villa y área anexa: validación de límites del título (migración 0071).
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { P, newOwnerProject, openTx, registerDoc } from "./works.helpers.mjs";

const MENSURA = "a0000000-0000-4000-8000-00000000000c";
// Remodelación sembrada en anteproyecto sobre un punto de villa.
const VILLA_PROJECT = "c3000000-0000-4000-8000-00000000000f";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

const STATUS = "select app.boundary_status($1) as s";
const REQUEST = "select * from app.request_boundary_validation($1, $2)";
const LIMIT = "select * from app.confirm_boundary_limit($1, $2, $3)";
const PROPOSE = "select * from app.submit_boundary_proposal($1, $2, $3)";
const EVALUATE = "select * from app.evaluate_boundary_proposal($1, $2, $3)";
const ANNEX = "select * from app.decide_annex_area($1, $2, $3, $4)";
const status = async (user, project) => (await tx.one(user, STATUS, [project])).s;
// Lo que falta para cerrar la etapa actual (los dos expedientes están en anteproyecto).
const missing = async (project) =>
  (await tx.one(P.admin, "select app.stage_missing($1) as m", [project])).m;

/** Obra nueva sobre el solar del propietario demo, ya en anteproyecto con el arquitecto activo. */
async function solarProject() {
  const project = (await newOwnerProject(tx, "Ampliación hacia el lindero")).id;
  const { versionId } = await registerDoc(tx, P.architect, project, "autorizacion", "Carta");
  await tx.as(
    P.review,
    "select * from app.submit_workflow_review($1, $2, 'autorizacion', 'aprobado', 'ok')",
    [project, versionId],
  );
  return project;
}

describe("validación de límites (Manual §2.4)", () => {
  it("punto de villa: obligatoria para cerrar el anteproyecto de una remodelación", async () => {
    const s = await status(P.admin, VILLA_PROJECT);
    assert.equal(s.villa_point, true);
    assert.equal(s.required, true);
    assert.equal(s.active, null);
    const m = await missing(VILLA_PROJECT);
    assert.ok(m.some((x) => x.startsWith("Punto de villa: falta la confirmación escrita")));
  });

  let project;
  let id;

  it("solar: la pide quien tramita y Mensura entra al expediente", async () => {
    project = await solarProject();
    const s = await status(P.owner, project);
    assert.equal(s.required, false, "en un solar es «si aplica»");
    assert.equal(s.can.request, true);
    await tx.expectError(P.legal, REQUEST, [project, null], "42501");
    const row = await tx.one(P.architect, REQUEST, [project, "Terraza hacia el lindero posterior"]);
    id = row.id;
    assert.equal(row.status, "solicitada");
    await tx.expectError(P.owner, REQUEST, [project, null], "CDE01"); // una a la vez
    assert.ok(
      (await missing(project)).includes("Validación de límites del título en curso (Manual §2.4)"),
    );
    assert.equal((await status(MENSURA, project)).can.confirm_limit, true);
  });

  it("1. Mensura confirma el límite con el levantamiento", async () => {
    await tx.expectError(P.architect, LIMIT, [id, "linderos", null], "42501");
    await tx.expectError(MENSURA, LIMIT, [id, "linderos", null], "CDE01"); // falta levantamiento
    await registerDoc(tx, MENSURA, project, "levantamiento_limites", "Levantamiento de Mensura");
    await tx.expectError(MENSURA, LIMIT, [id, "huella", null], "22023"); // un solar tiene linderos
    const row = await tx.one(MENSURA, LIMIT, [id, "linderos", "Linderos según título"]);
    assert.equal(row.status, "limite_confirmado");
  });

  it("2. quien tramita somete el plano con lo existente y lo propuesto", async () => {
    // El levantamiento de Mensura no cuenta como propuesta.
    await tx.expectError(P.architect, PROPOSE, [id, false, null], "CDE01");
    await registerDoc(tx, P.architect, project, "levantamiento_limites", "Existente y propuesto");
    assert.equal((await status(P.architect, project)).proposal_plan_ready, true);
    await tx.expectError(P.control, PROPOSE, [id, false, null], "42501");
    await tx.expectError(P.architect, PROPOSE, [id, true, ""], "CDE01"); // describir lo de fuera
    const row = await tx.one(P.architect, PROPOSE, [id, true, "Terraza 3 m fuera del lindero"]);
    assert.equal(row.status, "propuesta_sometida");
  });

  it("3. Arquitectura: con algo fuera no «procede»; pide ajustes o evalúa área anexa", async () => {
    await tx.expectError(P.architect, EVALUATE, [id, "ajustes", "Recorte"], "42501");
    await tx.expectError(P.review, EVALUATE, [id, "procede", null], "CDE01");
    await tx.expectError(P.review, EVALUATE, [id, "ajustes", ""], "CDE01");
    const adjusted = await tx.one(P.review, EVALUATE, [id, "ajustes", "Recorte la terraza"]);
    assert.equal(adjusted.status, "limite_confirmado");
    await tx.one(P.architect, PROPOSE, [id, true, "Terraza 1 m fuera del lindero"]);
    const annex = await tx.one(P.review, EVALUATE, [id, "area_anexa", "Evaluar compra del área"]);
    assert.equal(annex.status, "evaluacion_anexa");
  });

  it("3b. el Directorio decide el área anexa y queda la confirmación escrita", async () => {
    await tx.expectError(P.review, ANNEX, [id, "aprobada", 12, "Procede la venta"], "42501");
    await tx.expectError(P.admin, ANNEX, [id, "aprobada", null, "Procede la venta"], "22023");
    const row = await tx.one(P.admin, ANNEX, [id, "aprobada", 12.5, "Procede el área anexa"]);
    assert.equal(row.status, "confirmada");
    assert.match(row.confirmation_code, /^VL-.+-1$/);
    assert.equal(Number(row.annex_area_m2), 12.5);
    const s = await status(P.owner, project);
    assert.equal(s.confirmed, true);
    assert.equal(s.active, null);
    assert.equal(s.history.length, 1);
    assert.ok(!(await missing(project)).some((x) => x.includes("límites")));
    const n = await tx.one(
      P.owner,
      "select count(*)::int as n from public.notifications where notification_type = 'boundary_confirmed'",
    );
    assert.ok(n.n >= 1);
  });

  it("sin nada fuera del límite, Arquitectura confirma directo; el área anexa puede no ser posible", async () => {
    const second = (await tx.one(P.owner, REQUEST, [project, "Pérgola"])).id;
    await tx.one(MENSURA, LIMIT, [second, "linderos", null]);
    await tx.one(P.architect, PROPOSE, [second, true, "Pérgola fuera del lindero"]);
    await tx.one(P.review, EVALUATE, [second, "area_anexa", "Evaluar área"]);
    const denied = await tx.one(P.admin, ANNEX, [
      second,
      "no_posible",
      null,
      "No se vende esa área",
    ]);
    assert.equal(denied.status, "limite_confirmado", "ajustar dentro del límite");
    await tx.one(P.architect, PROPOSE, [second, false, null]);
    const ok = await tx.one(P.review, EVALUATE, [second, "procede", null]);
    assert.equal(ok.status, "confirmada");
    assert.match(ok.confirmation_code, /-2$/);
  });

  it("retirar: quien la pidió, antes de someter la propuesta", async () => {
    const third = (await tx.one(P.owner, REQUEST, [project, null])).id;
    await tx.expectError(
      P.architect,
      "select * from app.withdraw_boundary_validation($1, null)",
      [third],
      "42501",
    );
    const row = await tx.one(
      P.owner,
      "select * from app.withdraw_boundary_validation($1, 'Error')",
      [third],
    );
    assert.equal(row.status, "retirada");
  });
});
