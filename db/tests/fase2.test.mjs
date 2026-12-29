// R2.4 · Fase 2: proyecto ejecutivo y técnico (migración 0062).
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  P,
  approveStage,
  fillStageSlots,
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

const F27 = {
  area_solar_m2: 1850,
  huella_m2: 520,
  construccion_total_m2: 885,
  area_verde_m2: 970,
  rodamiento_m2: 360,
  niveles: 2,
  altura_cumbrera_m: 9.2,
  npt_m: 0.8,
  retiro_frontal_m: 6,
  retiro_posterior_m: 6,
  retiro_lateral_izq_m: 5,
  retiro_lateral_der_m: 5,
  techo_plano_pct: 12,
  pendiente_principal_grados: 25,
  pendiente_secundaria_grados: 18,
  dormitorios: 4,
  estacionamientos: 4,
  estacionamientos_techados: 2,
};
const REVIEW = "select * from app.submit_workflow_review($1, $2, $3, 'aprobado', 'ok')";
const DECLARE = "select * from app.declare_executive_areas($1, $2, $3)";
const phaseOf = async (id) =>
  (await tx.one(P.admin, "select phase from public.projects where id = $1", [id])).phase;
const missingOf = async (id) =>
  (await tx.one(P.review, "select app.stage_missing($1) as m", [id])).m.join(" | ");

/**
 * Obra nueva en planos técnicos con el Formulario de Entrega del F-27 sometido en el
 * anteproyecto (huella 520 m², construcción total 885 m²).
 */
async function inTechnicalPlans() {
  // Cada prueba abre otra obra nueva; una propiedad admite un solo expediente abierto (0078,
  // 0084), así que se libera o se usa otro solar del propietario.
  const lot = { id: await freeOwnerLot(tx) };
  await tx.as(P.admin, "select app.set_property_terrain($1, $2::jsonb)", [
    lot.id,
    { sector_id: "los-limones" },
  ]);
  const project = await tx.one(
    P.owner,
    "select * from app.create_project($1, null, 'Fase 2', 'obra_nueva', 'architect.demo@costasur.com')",
    [lot.id],
  );
  await tx.as(P.owner, "select app.confirm_owner_authorization($1, $2, null, 'todo', null)", [
    project.id,
    P.architect,
  ]);
  await tx.as(P.architect, "select app.save_delivery_form($1, $2::jsonb)", [project.id, F27]);
  await tx.as(
    P.owner,
    "select app.save_delivery_form_owner($1, 'Laura', 'Méndez', '809-555-0142', null, null)",
    [project.id],
  );
  await tx.as(P.architect, "select app.submit_delivery_form($1)", [project.id]);
  // [0087] Cada espacio del anteproyecto cargado (o «no aplica») y aprobado.
  await fillStageSlots(tx, project.id, P.architect);
  await approveStage(tx, project.id, "anteproyecto");
  await tx.as(P.review, "select app.record_committee_recommendation($1, 'favorable', null)", [
    project.id,
  ]);
  const letter = await registerDoc(tx, P.admin, project.id, "carta_directorio", "Carta");
  await tx.as(P.admin, "select app.record_board_decision($1, 'aprobado', null, $2)", [
    project.id,
    letter.documentId,
  ]);
  assert.equal(await phaseOf(project.id), "planos_tecnicos");
  return project;
}

describe("gates de planos técnicos por departamento", () => {
  it("los estructurales son requisito y los aprueba Arquitectura (Departamento de Diseño)", async () => {
    const project = await inTechnicalPlans();
    assert.match(await missingOf(project.id), /Falta el PDF de Estructural/);
    const structural = await registerDoc(
      tx,
      P.architect,
      project.id,
      "estructural",
      "Estructurales",
    );
    // Depositarlos no basta: sin aprobación siguen pendientes.
    assert.match(await missingOf(project.id), /Estructurales: pendiente de revisión/);
    // Electricidad no aprueba estructurales.
    await tx.expectError(
      P.electrica,
      REVIEW,
      [project.id, structural.versionId, "planos_tecnicos"],
      "42501",
    );
    await tx.as(P.review, REVIEW, [project.id, structural.versionId, "planos_tecnicos"]);
    assert.doesNotMatch(await missingOf(project.id), /estructural/i);
  });

  it("el plano de disciplina lo dictamina su departamento y lo sella Arquitectura (0083)", async () => {
    const project = await inTechnicalPlans();
    const electric = await registerDoc(tx, P.architect, project.id, "electrico", "Eléctrico");
    // Sin el dictamen de Electricidad, Arquitectura no sella.
    await tx.expectError(
      P.review,
      REVIEW,
      [project.id, electric.versionId, "planos_tecnicos"],
      "CDE01",
    );
    assert.match(await missingOf(project.id), /Eléctrico: pendiente de revisión de Electricidad/);
    await tx.as(P.electrica, REVIEW, [project.id, electric.versionId, "planos_tecnicos"]);
    assert.match(
      await missingOf(project.id),
      /Eléctrico: dictamen favorable de Electricidad; falta el sello de Arquitectura y Diseño/,
    );
    await tx.as(P.review, REVIEW, [project.id, electric.versionId, "planos_tecnicos"]);
    assert.doesNotMatch(await missingOf(project.id), /Eléctrico/);
  });

  it("con todo aprobado, falta el programa de áreas; al declararlo, la etapa cierra sola", async () => {
    const project = await inTechnicalPlans();
    await fillStageSlots(tx, project.id, P.architect);
    await approveStage(tx, project.id, "planos_tecnicos");
    assert.equal(await phaseOf(project.id), "planos_tecnicos");
    assert.match(await missingOf(project.id), /programa de áreas del proyecto ejecutivo/);
    const row = await tx.one(P.architect, DECLARE, [project.id, 530, 900]);
    assert.equal(row.accepted, true);
    assert.equal(Number(row.variation_pct), 1.9);
    assert.equal(await phaseOf(project.id), "inicio_obra");
  });
});

describe("coherencia con el anteproyecto", () => {
  it("si el programa cambia más del 10 %, vuelve a anteproyecto con el formulario por someter", async () => {
    const project = await inTechnicalPlans();
    const row = await tx.one(P.architect, DECLARE, [project.id, 520, 1000]);
    assert.equal(row.accepted, false);
    assert.equal(Number(row.variation_pct), 13);
    assert.equal(Number(row.threshold_pct), 10);
    assert.equal(await phaseOf(project.id), "anteproyecto");
    const form = await tx.one(
      P.architect,
      "select submitted_at from public.delivery_forms where project_id = $1",
      [project.id],
    );
    assert.equal(form.submitted_at, null, "el formulario hay que someterlo de nuevo");
    const event = await tx.one(
      P.owner,
      "select comment from public.workflow_events where project_id = $1 and event_type = 'coherence_returned'",
      [project.id],
    );
    assert.match(event.comment, /13(\.0)? % \(umbral 10/);
  });

  it("solo quien tramita y solo en planos técnicos; áreas positivas", async () => {
    const project = await inTechnicalPlans();
    await tx.expectError(P.owner, DECLARE, [project.id, 520, 885], "42501");
    await tx.expectError(P.architect, DECLARE, [project.id, 0, 885], "22023");
    await tx.as(P.architect, DECLARE, [project.id, 520, 1000]); // vuelve a anteproyecto
    await tx.expectError(P.architect, DECLARE, [project.id, 520, 885], "CDE01");
  });
});

describe("permisos de instituciones dominicanas (evidencia del propietario)", () => {
  const SET = "select * from app.set_project_permit($1, $2, $3, $4, $5)";

  it("checklist de kb: pendiente, presentado con constancia o no aplica con motivo", async () => {
    const project = await inTechnicalPlans();
    const { rows: before } = await tx.as(P.owner, "select * from app.project_permits($1)", [
      project.id,
    ]);
    assert.deepEqual(
      before.map((p) => [p.permit_key, p.status]),
      [
        ["mivhed", "pendiente"],
        ["ayuntamiento", "pendiente"],
        ["medio_ambiente", "pendiente"],
      ],
    );
    await tx.expectError(P.owner, SET, [project.id, "mivhed", "presentado", null, null], "CDE01");
    const doc = await registerDoc(
      tx,
      P.owner,
      project.id,
      "permiso_institucional",
      "Licencia MIVHED",
    );
    await tx.as(P.owner, SET, [project.id, "mivhed", "presentado", doc.documentId, null]);
    await tx.expectError(
      P.owner,
      SET,
      [project.id, "medio_ambiente", "no_aplica", null, " "],
      "CDE01",
    );
    await tx.as(P.owner, SET, [
      project.id,
      "medio_ambiente",
      "no_aplica",
      null,
      "Remodelación interior, sin impacto ambiental.",
    ]);
    const { rows } = await tx.as(P.review, "select * from app.project_permits($1)", [project.id]);
    assert.deepEqual(
      rows.map((p) => [p.permit_key, p.status]),
      [
        ["mivhed", "presentado"],
        ["ayuntamiento", "pendiente"],
        ["medio_ambiente", "no_aplica"],
      ],
    );
    assert.equal(rows[0].document_title, "Licencia MIVHED");
  });

  it("los presenta el propietario; permiso desconocido 22023; antes de planos técnicos no", async () => {
    const project = await inTechnicalPlans();
    await tx.expectError(
      P.architect,
      SET,
      [project.id, "ayuntamiento", "no_aplica", null, "No"],
      "42501",
    );
    await tx.expectError(P.owner, SET, [project.id, "inventado", "no_aplica", null, "No"], "22023");
    // No bloquea: con permisos pendientes la etapa cierra igual (Costasur no los emite).
    await fillStageSlots(tx, project.id, P.architect);
    await approveStage(tx, project.id, "planos_tecnicos");
    await tx.as(P.architect, DECLARE, [project.id, 520, 885]);
    assert.equal(await phaseOf(project.id), "inicio_obra");
  });
});
