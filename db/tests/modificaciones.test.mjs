// R3.4 · Modificaciones con obra iniciada y cambio de mantenimiento a trámite mayor (0067).
// Requiere: npm run db:reset. Va en serie (db/scripts/test-db.mjs): versiona los planos de
// CDE-DEMO-001, que otras pruebas también leen.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  DEMO_PROJECT,
  P,
  companionDwg,
  completeRegistration,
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

const ARQ_DOC = "c0000000-0000-4000-8000-000000000101";
const ARQ_V1 = "d0000000-0000-4000-8000-000000010101";
const EST_DOC = "c0000000-0000-4000-8000-000000000102";
const STATUS = "select app.modification_status($1) as s";
const OPEN = "select * from app.open_modification($1, $2)";
const REVIEW = "select * from app.submit_workflow_review($1, $2, $3, $4, $5)";
const status = async (user = P.architect) => (await tx.one(user, STATUS, [DEMO_PROJECT])).s;
const phaseOf = async (id) =>
  (await tx.one(P.admin, "select phase from public.projects where id = $1", [id])).phase;

/** Nueva versión (sometida) de un documento, como la carga la API. */
async function newVersion(user, documentId) {
  const versionId = randomUUID();
  await tx.as(
    user,
    "select app.add_document_version($1, $2, 'plano_v.pdf', 'application/pdf', 2048, $3, $4, true)",
    [
      documentId,
      versionId,
      "e".repeat(64),
      `${DEMO_PROJECT}/${documentId}/${versionId}_plano_v.pdf`,
    ],
  );
  return versionId;
}

describe("modificación con la obra activa", () => {
  let token;

  it("sin modificación abierta no se cargan planos con la obra activa", async () => {
    const s = await status();
    assert.equal(s.can_modify, true);
    assert.equal(s.can_escalate, false);
    assert.equal(s.open, null);
    token = (await tx.one(P.owner, "select token from app.seal_document_version($1)", [ARQ_V1]))
      .token;
    const versionId = randomUUID();
    await tx.expectError(
      P.architect,
      "select app.add_document_version($1, $2, 'x.pdf', 'application/pdf', 10, $3, $4, true)",
      [ARQ_DOC, versionId, "e".repeat(64), `${DEMO_PROJECT}/${ARQ_DOC}/${versionId}_x.pdf`],
      "42501",
    );
  });

  it("un botón y un motivo; quien no tramita no la pide", async () => {
    await tx.expectError(P.legal, OPEN, [DEMO_PROJECT, "Cambio de fachada"], "42501");
    await tx.expectError(P.architect, OPEN, [DEMO_PROJECT, " "], "CDE01");
    const row = await tx.one(P.architect, OPEN, [DEMO_PROJECT, "Ampliar la terraza posterior"]);
    assert.equal(row.status, "abierta");
    await tx.expectError(P.owner, OPEN, [DEMO_PROJECT, "Otra"], "CDE01");
  });

  it("la nueva versión en revisión no sustituye a la aprobada en obra", async () => {
    const v2 = await newVersion(P.architect, ARQ_DOC);
    const s = await status();
    assert.equal(s.open.documents.length, 1);
    assert.equal(s.open.documents[0].version_number, 2);
    assert.equal(await phaseOf(DEMO_PROJECT), "obra_activa", "la obra sigue");
    const { v } = await tx.one(null, "select app.verify_seal($1) as v", [token]);
    assert.equal(v.is_current, true);
    assert.equal(v.current_version_number, 1);
    await tx.expectError(P.architect, "select app.withdraw_modification($1)", [s.open.id], "CDE01");
    return v2;
  });

  it("Arquitectura revisa en la etapa «modificacion»; aprobada, la modificación se cierra", async () => {
    const versionId = (
      await tx.one(P.admin, "select current_version_id as id from public.documents where id = $1", [
        ARQ_DOC,
      ])
    ).id;
    await tx.expectError(
      P.review,
      REVIEW,
      [DEMO_PROJECT, versionId, "planos_tecnicos", "aprobado", "ok"],
      "CDE01",
    );
    await tx.expectError(
      P.electrica,
      REVIEW,
      [DEMO_PROJECT, versionId, "modificacion", "aprobado", "ok"],
      "42501",
    );
    // [0087] Se sella el PDF con el DWG de la hoja al día: el arquitecto lo carga.
    await companionDwg(tx, P.architect, DEMO_PROJECT, ARQ_DOC, { bump: true });
    await tx.as(P.review, REVIEW, [
      DEMO_PROJECT,
      versionId,
      "modificacion",
      "aprobado",
      "Conforme",
    ]);
    const s = await status();
    assert.equal(s.open, null);
    assert.equal(s.history[0].status, "aprobada");
    assert.equal(await phaseOf(DEMO_PROJECT), "obra_activa");
    const { v } = await tx.one(null, "select app.verify_seal($1) as v", [token]);
    assert.equal(v.is_current, false, "la v1 sellada quedó sustituida por la v2 aprobada");
    assert.equal(v.current_version_number, 2);
    const sealable = await tx.one(P.owner, "select app.can_seal_version($1) as ok", [versionId]);
    assert.equal(sealable.ok, true, "la v2 aprobada se puede sellar");
  });

  it("Arquitectura rechaza con motivo: las versiones vuelven al tramitador", async () => {
    const row = await tx.one(P.architect, OPEN, [DEMO_PROJECT, "Cambiar la losa de techo"]);
    const v = await newVersion(P.architect, EST_DOC);
    await tx.expectError(
      P.architect,
      "select app.reject_modification($1, $2)",
      [row.id, "No"],
      "42501",
    );
    await tx.expectError(
      P.review,
      "select app.reject_modification($1, $2)",
      [row.id, " "],
      "CDE01",
    );
    await tx.as(P.review, "select app.reject_modification($1, $2)", [
      row.id,
      "Excede la altura máxima",
    ]);
    const version = await tx.one(
      P.admin,
      "select cde_state, rejection_reason from public.document_versions where id = $1",
      [v],
    );
    assert.deepEqual(version, { cde_state: "wip", rejection_reason: "Excede la altura máxima" });
    // En la transacción de prueba todas las horas coinciden: se busca por estado.
    assert.ok((await status()).history.some((h) => h.status === "rechazada"));
  });

  it("sin nada cargado, quien la pidió la retira", async () => {
    const row = await tx.one(P.architect, OPEN, [DEMO_PROJECT, "Revisar el muro perimetral"]);
    await tx.expectError(P.contractor, "select app.withdraw_modification($1)", [row.id], "42501");
    const done = await tx.one(P.architect, "select * from app.withdraw_modification($1)", [row.id]);
    assert.equal(done.status, "retirada");
  });
});

describe("mantenimiento → trámite mayor", () => {
  it("antes de ampliar el alcance: vuelve a anteproyecto con el registro reiniciado", async () => {
    const lot = await tx.one(
      P.owner,
      "select id from public.properties where property_code = 'DEMO-LOTE-006'",
    );
    const project = (
      await tx.one(
        P.owner,
        "select * from app.create_project($1, null, 'Mantenimiento a ampliar', 'mantenimiento', 'architect.demo@costasur.com')",
        [lot.id],
      )
    ).id;
    const { versionId } = await registerDoc(tx, P.architect, project, "autorizacion", "Carta");
    await tx.as(
      P.review,
      "select * from app.submit_workflow_review($1, $2, 'autorizacion', 'aprobado', 'ok')",
      [project, versionId],
    );
    await tx.as(
      P.owner,
      "select * from app.authorize_contractor($1, 'contractor.demo@costasur.com')",
      [project],
    );
    await completeRegistration(tx, project);
    await tx.as(P.control, "select * from app.issue_works_license($1)", [project]);
    assert.equal(await phaseOf(project), "obra_activa");

    const s = (await tx.one(P.owner, STATUS, [project])).s;
    assert.equal(s.can_escalate, true);
    assert.equal(s.can_modify, false);
    await tx.expectError(P.owner, OPEN, [project, "Ampliar"], "CDE01"); // sin planos: cambiar a mayor

    const ESCALATE = "select * from app.escalate_to_major($1, $2, $3)";
    await tx.expectError(P.legal, ESCALATE, [project, "obra_nueva", "Construir la casa"], "42501");
    await tx.expectError(P.owner, ESCALATE, [project, "obra_menor", "Ampliar cocina"], "22023");
    await tx.expectError(P.owner, ESCALATE, [project, "obra_nueva", " "], "CDE01");
    const after = await tx.one(P.owner, ESCALATE, [
      project,
      // 0085: el solar solo admite obra nueva; la limpieza pasa a obra nueva.
      "obra_nueva",
      "Construir la casa",
    ]);
    assert.equal(after.phase, "anteproyecto");
    assert.equal(after.procedure_track, "mayor");
    const reg = (await tx.one(P.owner, "select app.works_registration_status($1) as s", [project]))
      .s;
    assert.equal(reg.registration.license_id, null);
    assert.equal(reg.registration.owner_accepted_at, null);
    assert.equal(reg.registration.work_type, "construccion_villa");
    const license = await tx.one(
      P.admin,
      "select status from public.licenses where project_id = $1 and license_type = 'inicio_obra'",
      [project],
    );
    assert.equal(license.status, "issued", "la licencia de mantenimiento sigue para su alcance");
    const history = await tx.one(
      P.admin,
      "select count(*)::int as n from public.workflow_events where project_id = $1 and event_type = 'works_registration_superseded'",
      [project],
    );
    assert.equal(history.n, 1, "el registro anterior queda en el historial");
    await tx.expectError(P.owner, ESCALATE, [project, "anexo", "Otra vez"], "CDE01");
  });
});
