// R2.3 · Comité de Diseño → Directorio de Planificación (migración 0060).
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  P,
  approveStage,
  fillStageSlots,
  openTx,
  registerDoc,
  releaseTestProjects,
} from "./works.helpers.mjs";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

const RECOMMEND = "select * from app.record_committee_recommendation($1, $2, $3)";
const DECIDE = "select * from app.record_board_decision($1, $2, $3, $4)";
const LOT = "select id from public.properties where property_code = 'DEMO-LOTE-006'";

/** Trámite de vía mayor con el anteproyecto aprobado: queda en el Comité de Diseño. */
async function inCommittee() {
  await releaseTestProjects(tx);
  const lot = await tx.one(P.owner, LOT);
  const project = await tx.one(
    P.owner,
    "select * from app.create_project($1, null, 'Comité R2.3', 'obra_nueva', 'architect.demo@costasur.com')",
    [lot.id],
  );
  await tx.as(P.owner, "select app.confirm_owner_authorization($1, $2, null, 'todo', null)", [
    project.id,
    P.architect,
  ]);
  // [0087] Cada espacio del anteproyecto cargado (o «no aplica») y aprobado.
  await fillStageSlots(tx, project.id, P.architect);
  await approveStage(tx, project.id, "anteproyecto");
  return project;
}

const phaseOf = async (id) =>
  (await tx.one(P.admin, "select phase from public.projects where id = $1", [id])).phase;

describe("el anteproyecto aprobado pasa al Comité, no a planos técnicos", () => {
  it("entra al Comité con sesión el próximo martes a las 9:00 y actividad en la agenda", async () => {
    const project = await inCommittee();
    assert.equal(await phaseOf(project.id), "revision_tecnica");
    const review = await tx.one(
      P.review,
      `select r.session_at, r.activity_id,
              extract(isodow from r.session_at at time zone 'America/Santo_Domingo') as dow,
              to_char(r.session_at at time zone 'America/Santo_Domingo', 'HH24:MI') as hour
         from public.project_board_reviews r where r.project_id = $1 and r.stage = 'comite'`,
      [project.id],
    );
    assert.equal(Number(review.dow), 2);
    assert.equal(review.hour, "09:00");
    assert.ok(new Date(review.session_at) > new Date());
    // La sesión aparece en la agenda de Revisión Técnica.
    const activity = await tx.one(
      P.review,
      "select activity_type, title from public.calendar_activities where id = $1",
      [review.activity_id],
    );
    assert.equal(activity.activity_type, "revision");
    assert.match(activity.title, /^Comité de Diseño · /);
  });

  it("sin la carta del Directorio no hay planos técnicos (gate)", async () => {
    const project = await inCommittee();
    await tx.expectError(
      P.architect,
      "select app.register_document(gen_random_uuid(), gen_random_uuid(), $1, 'arquitectonico', 'Plano', null, false, 'a.pdf', 'application/pdf', 1, $2, 'x/y/z')",
      [project.id, "a".repeat(64)],
      "42501",
    );
    await tx.as(P.review, RECOMMEND, [project.id, "favorable", null]);
    // Aprobar sin carta no se acepta.
    await tx.expectError(P.admin, DECIDE, [project.id, "aprobado", null, null], "CDE01");
    assert.equal(await phaseOf(project.id), "directorio");
  });
});

describe("recomendación del Comité y decisión del Directorio", () => {
  it("Comité condicionado → Directorio el tercer jueves → aprobado con carta publicada", async () => {
    const project = await inCommittee();
    await tx.expectError(P.review, RECOMMEND, [project.id, "condicionada", " "], "CDE01");
    const after = await tx.one(P.review, RECOMMEND, [
      project.id,
      "condicionada",
      "Reducir el alero norte a 1,20 m.",
    ]);
    assert.equal(after.phase, "directorio");
    const board = await tx.one(
      P.admin,
      `select session_at, extract(isodow from session_at at time zone 'America/Santo_Domingo') as dow,
              extract(day from session_at at time zone 'America/Santo_Domingo') as day
         from public.project_board_reviews where project_id = $1 and stage = 'directorio'`,
      [project.id],
    );
    assert.equal(Number(board.dow), 4, "jueves");
    assert.ok(Number(board.day) >= 15 && Number(board.day) <= 21, "tercer jueves del mes");

    const letter = await registerDoc(tx, P.admin, project.id, "carta_directorio", "Carta");
    const approved = await tx.one(P.admin, DECIDE, [
      project.id,
      "aprobado",
      "Aprobado con la condición del Comité.",
      letter.documentId,
    ]);
    assert.equal(approved.phase, "planos_tecnicos");
    const doc = await tx.one(P.owner, "select cde_state from public.documents where id = $1", [
      letter.documentId,
    ]);
    assert.equal(doc.cde_state, "published", "el propietario ve la carta publicada");
    // Ahora sí se suben planos técnicos.
    await registerDoc(tx, P.architect, project.id, "arquitectonico", "Planos");
  });

  it("el Directorio devuelve: vuelve a anteproyecto; al completarlo, otra vez al Comité", async () => {
    const project = await inCommittee();
    await tx.as(P.review, RECOMMEND, [project.id, "desfavorable", "Supera la construcción total."]);
    await tx.expectError(P.admin, DECIDE, [project.id, "devuelto", "", null], "CDE01");
    const back = await tx.one(P.admin, DECIDE, [project.id, "devuelto", "Ajustar áreas.", null]);
    assert.equal(back.phase, "anteproyecto");
    const doc = await registerDoc(tx, P.architect, project.id, "anteproyecto", "Anteproyecto v2");
    await tx.as(
      P.review,
      "select app.submit_workflow_review($1, $2, 'anteproyecto', 'aprobado', 'ok')",
      [project.id, doc.versionId],
    );
    assert.equal(await phaseOf(project.id), "revision_tecnica");
    const { rows } = await tx.as(
      P.admin,
      "select stage, decision from public.project_board_reviews where project_id = $1 order by decided_at nulls last, stage",
      [project.id],
    );
    assert.deepEqual(
      rows.map((r) => [r.stage, r.decision]),
      [
        ["comite", "desfavorable"],
        ["directorio", "devuelto"],
        ["comite", null],
      ],
    );
  });

  it("quién decide: el Comité, Revisión Técnica; el Directorio, Administración General", async () => {
    const project = await inCommittee();
    for (const user of [P.architect, P.owner, P.control]) {
      await tx.expectError(user, RECOMMEND, [project.id, "favorable", null], "42501");
    }
    await tx.expectError(P.review, RECOMMEND, [project.id, "excelente", null], "22023");
    await tx.as(P.review, RECOMMEND, [project.id, "favorable", null]);
    await tx.expectError(P.review, DECIDE, [project.id, "devuelto", "No", null], "42501");
    await tx.expectError(P.gobernanza, DECIDE, [project.id, "devuelto", "No", null], "CDE04");
  });

  it("A6 mide los días del Comité al Directorio y el expediente sabe cuánto lleva esperando", async () => {
    const project = await inCommittee();
    const waiting = await tx.one(P.review, "select app.board_waiting_days($1) as d", [project.id]);
    assert.equal(waiting.d, 0);
    await tx.as(P.review, RECOMMEND, [project.id, "favorable", null]);
    const letter = await registerDoc(tx, P.admin, project.id, "carta_directorio", "Carta");
    await tx.as(P.admin, DECIDE, [project.id, "aprobado", null, letter.documentId]);
    const panel = (await tx.one(P.admin, "select app.arquitectura_panel() as p")).p;
    const a6 = panel.indicators.find((i) => i.code === "A6");
    assert.notEqual(a6.value, null);
    assert.ok(Number(a6.value) >= 0);
  });
});
