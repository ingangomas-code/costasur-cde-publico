// Recorrido completo del workflow (PRD §8) con RLS activo, como cada persona demo.
// Requiere: docker compose up -d db && npm run db:reset
// Ejecuta:   node --test db/tests
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import dotenv from "dotenv";
import pg from "pg";
import { completeRegistrationSql } from "./lib/registration.mjs";
import { companionDwg, fillStageSlots } from "./works.helpers.mjs";

dotenv.config({ path: new URL("../../.env", import.meta.url) });

const URL_APP =
  process.env.DATABASE_URL_APP ?? "postgres://cde_app:cde_app_local@localhost:55432/costasur_cde";

const P = {
  admin: "a0000000-0000-4000-8000-000000000001",
  gobernanza: "a0000000-0000-4000-8000-000000000002",
  owner: "a0000000-0000-4000-8000-000000000003",
  architect: "a0000000-0000-4000-8000-000000000004",
  contractor: "a0000000-0000-4000-8000-000000000005",
  review: "a0000000-0000-4000-8000-000000000006",
  control: "a0000000-0000-4000-8000-000000000007",
  legal: "a0000000-0000-4000-8000-000000000008",
  electrica: "a0000000-0000-4000-8000-000000000009",
};

let db;

// Cambia de persona dentro de la transaccion (equivale a una peticion de la API por usuario).
async function as(userId, sql, params = []) {
  await db.query("select set_config('app.user_id', $1, true)", [userId]);
  return db.query(sql, params);
}

// Ejecuta algo que debe fallar sin abortar la transaccion de prueba.
async function expectError(userId, sql, params, sqlstate) {
  await db.query("savepoint attempt");
  try {
    await as(userId, sql, params);
    assert.fail(`se esperaba el error ${sqlstate}`);
  } catch (error) {
    if (error.code === undefined && error.name === "AssertionError") throw error;
    assert.equal(error.code, sqlstate, error.message);
  } finally {
    await db.query("rollback to savepoint attempt");
  }
}

async function registerDoc(userId, projectId, category, title) {
  const documentId = randomUUID();
  const versionId = randomUUID();
  const { rows } = await as(
    userId,
    "select app.register_document($1,$2,$3,$4,$5,null,false,$6,'application/pdf',1024,$7,$8) as r",
    [
      documentId,
      versionId,
      projectId,
      category,
      title,
      "plano.pdf",
      "f".repeat(64),
      `${projectId}/${documentId}/${versionId}_plano.pdf`,
    ],
  );
  // [0087] Un plano se sella con su DWG: se carga junto al PDF, como haría quien tramita.
  await companionDwg(txLike, userId, projectId, documentId);
  return { documentId, versionId, result: rows[0].r };
}

/** La transacción de este archivo con la forma que esperan los ayudantes de works.helpers. */
const txLike = {
  as: (userId, sql, params = []) => as(userId, sql, params),
  one: async (userId, sql, params = []) => (await as(userId, sql, params)).rows[0],
};

/** Aprueba como Administración: en un plano de disciplina, dictamen y luego sello. */
async function approveAsAdmin(projectId, versionId, stage) {
  await approve(P.admin, projectId, versionId, stage);
  const state = await as(P.admin, "select cde_state from public.document_versions where id = $1", [
    versionId,
  ]);
  if (state.rows[0].cde_state === "shared") await approve(P.admin, projectId, versionId, stage);
}

const approve = (userId, projectId, versionId, stage) =>
  as(userId, "select * from app.submit_workflow_review($1,$2,$3,'aprobado','ok')", [
    projectId,
    versionId,
    stage,
  ]);

const phaseOf = async (projectId) =>
  (await as(P.admin, "select phase from public.projects where id = $1", [projectId])).rows[0].phase;

describe("workflow del CDE con RLS", () => {
  before(async () => {
    db = new pg.Client({ connectionString: URL_APP });
    await db.connect();
    await db.query("begin");
  });
  after(async () => {
    await db.query("rollback");
    await db.end();
  });

  let projectId;

  it("el propietario solo ve sus activos y no ve datos internos", async () => {
    const properties = await as(P.owner, "select property_code from public.properties order by 1");
    assert.deepEqual(
      properties.rows.map((r) => r.property_code),
      ["DEMO-LOTE-006", "DEMO-LOTE-008", "DEMO-VILLA-001", "DEMO-VILLA-004", "DEMO-VILLA-005"],
    );
    const reviews = await as(P.owner, "select count(*)::int n from public.reviews");
    assert.equal(reviews.rows[0].n, 0);
    const incidents = await as(P.owner, "select count(*)::int n from public.incidents");
    assert.equal(incidents.rows[0].n, 0);
    const contractor = await as(P.contractor, "select count(*)::int n from public.properties");
    assert.equal(contractor.rows[0].n, 1, "el contratista solo ve el activo de su expediente");
  });

  it("el propietario abre un expediente sobre su lote vacío", async () => {
    const lot = (
      await as(P.owner, "select id from public.properties where property_code = 'DEMO-LOTE-006'")
    ).rows[0].id;
    await expectError(
      P.contractor,
      "select * from app.create_project($1,null,'Intruso','obra_nueva','architect.demo@costasur.com')",
      [lot],
      "42501",
    );
    await expectError(
      P.owner,
      "select * from app.create_project($1,null,'X','obra_nueva','no.existe@costasur.com')",
      [lot],
      "CDE01",
    );
    const { rows } = await as(
      P.owner,
      "select * from app.create_project($1,null,'Casa en Lote 6','obra_nueva','architect.demo@costasur.com')",
      [lot],
    );
    projectId = rows[0].id;
    assert.equal(rows[0].phase, "autorizacion_inicial");
    assert.match(rows[0].project_code, /^DEMO-LOTE-006-\d{4}-\d{4}$/);
    const members = await as(
      P.admin,
      "select membership_role, status from public.project_members where project_id = $1 order by 1, 2",
      [projectId],
    );
    const roles = members.rows.map((m) => `${m.membership_role}:${m.status}`);
    assert.ok(roles.includes("propietario:active"));
    assert.ok(roles.includes("arquitecto:pending"));
    assert.ok(roles.includes("revisor:active"), "Revisión Técnica y Legal asignados");
    assert.ok(roles.includes("control_obras:active"));
  });

  it("carta de autorización → aprobación habilita anteproyecto", async () => {
    await expectError(
      P.contractor,
      "select app.register_document($1,$2,$3,'autorizacion','Carta',null,false,'a.pdf','application/pdf',1,$4,$5)",
      [randomUUID(), randomUUID(), projectId, "f".repeat(64), "x/y/z"],
      "42501",
    );
    await expectError(
      P.architect,
      "select app.register_document($1,$2,$3,'anteproyecto','Ante',null,false,'a.pdf','application/pdf',1,$4,$5)",
      [randomUUID(), randomUUID(), projectId, "f".repeat(64), `${projectId}/x/y`],
      "42501",
    ); // fuera de fase
    const letter = await registerDoc(
      P.architect,
      projectId,
      "autorizacion",
      "Carta de autorización",
    );
    await expectError(
      P.architect,
      "select * from app.submit_workflow_review($1,$2,'autorizacion','aprobado','yo mismo')",
      [projectId, letter.versionId],
      "42501",
    );
    await approve(P.review, projectId, letter.versionId, "autorizacion");
    assert.equal(await phaseOf(projectId), "anteproyecto");
    const arch = await as(
      P.admin,
      "select status from public.project_members where project_id=$1 and membership_role='arquitecto'",
      [projectId],
    );
    assert.equal(arch.rows[0].status, "active");
  });

  it("anteproyecto → planos técnicos, con disciplinas y versionado", async () => {
    // El Formulario de Entrega es siempre obligatorio: aprobado solo, no cierra la etapa.
    const form = await registerDoc(
      P.architect,
      projectId,
      "formulario_entrega",
      "Formulario 01.01",
    );
    await approve(P.review, projectId, form.versionId, "anteproyecto");
    assert.equal(await phaseOf(projectId), "anteproyecto");
    // [0087] Cada espacio del anteproyecto cargado (o «no aplica») y aprobado.
    for (const doc of await fillStageSlots(txLike, projectId, P.architect)) {
      await approve(P.review, projectId, doc.versionId, "anteproyecto");
    }
    // R2.3: el anteproyecto aprobado pasa al Comité de Diseño y luego al Directorio.
    assert.equal(await phaseOf(projectId), "revision_tecnica");
    await expectError(
      P.architect,
      "select app.register_document($1,$2,$3,'arquitectonico','Plano',null,false,'a.pdf','application/pdf',1,$4,$5)",
      [randomUUID(), randomUUID(), projectId, "f".repeat(64), `${projectId}/x/y`],
      "42501",
    ); // sin carta del Directorio no hay planos técnicos
    await as(P.review, "select app.record_committee_recommendation($1, 'favorable', null)", [
      projectId,
    ]);
    assert.equal(await phaseOf(projectId), "directorio");
    const letter = await registerDoc(
      P.admin,
      projectId,
      "carta_directorio",
      "Carta del Directorio",
    );
    await as(P.admin, "select app.record_board_decision($1, 'aprobado', null, $2)", [
      projectId,
      letter.documentId,
    ]);
    assert.equal(await phaseOf(projectId), "planos_tecnicos");

    // R2.4: estructurales aprobados por Arquitectura y programa de áreas del ejecutivo.
    const structural = await registerDoc(P.architect, projectId, "estructural", "Estructurales");
    await approve(P.review, projectId, structural.versionId, "planos_tecnicos");
    await as(P.architect, "select app.declare_executive_areas($1, 300, 450)", [projectId]);

    const electric = await registerDoc(P.architect, projectId, "electrico", "Plano eléctrico");
    await approve(P.electrica, projectId, electric.versionId, "planos_tecnicos");
    // [0083] El dictamen de la disciplina no sella; lo sella Arquitectura.
    await approve(P.review, projectId, electric.versionId, "planos_tecnicos");
    assert.equal(await phaseOf(projectId), "planos_tecnicos", "una disciplina no avanza la fase");

    // Nueva versión (v2) del mismo documento.
    const v2 = randomUUID();
    const { rows } = await as(
      P.architect,
      "select app.add_document_version($1,$2,'plano_v2.pdf','application/pdf',2048,$3,$4) as r",
      [
        electric.documentId,
        v2,
        "e".repeat(64),
        `${projectId}/${electric.documentId}/${v2}_plano_v2.pdf`,
      ],
    );
    assert.equal(rows[0].r.version.version_number, 2);
    // El DWG de la hoja sube con el PDF: sin él al día no se sella.
    await companionDwg(txLike, P.architect, projectId, electric.documentId, { bump: true });
    const doc = await as(P.admin, "select current_version_id from public.documents where id = $1", [
      electric.documentId,
    ]);
    assert.equal(doc.rows[0].current_version_id, v2);
    // La versión anterior ya no es la vigente: no se puede revisar.
    await expectError(
      P.electrica,
      "select * from app.submit_workflow_review($1,$2,'planos_tecnicos','aprobado','x')",
      [projectId, electric.versionId],
      "CDE01",
    );

    // [0012] Aprobar el plano arquitectónico no cierra la etapa mientras la v2 eléctrica
    // esté pendiente de su disciplina; la etapa se cierra sola con la última aprobación.
    const arq = await registerDoc(P.architect, projectId, "arquitectonico", "Plano arquitectónico");
    await approve(P.review, projectId, arq.versionId, "planos_tecnicos");
    assert.equal(await phaseOf(projectId), "planos_tecnicos");
    // [0087] Las demás hojas del juego ejecutivo, cargadas (o «no aplica») y aprobadas.
    for (const doc of await fillStageSlots(txLike, projectId, P.architect)) {
      await approveAsAdmin(projectId, doc.versionId, "planos_tecnicos");
    }
    assert.equal(await phaseOf(projectId), "planos_tecnicos");
    await approve(P.electrica, projectId, v2, "planos_tecnicos");
    assert.equal(await phaseOf(projectId), "planos_tecnicos", "falta el sello de Arquitectura");
    await approve(P.review, projectId, v2, "planos_tecnicos");
    assert.equal(await phaseOf(projectId), "inicio_obra");
  });

  it("autorización del contratista y arranque de obra por Control de Obras", async () => {
    await expectError(
      P.architect,
      "select * from app.authorize_contractor($1,'contractor.demo@costasur.com')",
      [projectId],
      "42501",
    );
    await as(P.owner, "select * from app.authorize_contractor($1,'contractor.demo@costasur.com')", [
      projectId,
    ]);
    const request = (
      await as(
        P.contractor,
        "select * from app.create_contractor_request($1,'inicio_obra',current_date,'Inicio de obra')",
        [projectId],
      )
    ).rows[0];
    await expectError(
      P.contractor,
      "select * from app.resolve_contractor_request($1,'approved','yo')",
      [request.id],
      "42501",
    );
    // R3.1: el inicio se aprueba con el Registro de Obra 01.05 completo.
    await completeRegistrationSql(as, P, projectId);
    await as(
      P.control,
      "select * from app.resolve_contractor_request($1,'approved','Autorizado')",
      [request.id],
    );
    assert.equal(await phaseOf(projectId), "obra_activa");
  });

  it("obra activa: bitácora actualiza el avance físico y el propietario no escribe", async () => {
    await as(
      P.contractor,
      "insert into public.logbook_entries (project_id, author_id, progress_percent, title, description) values ($1,$2,15,'Replanteo','Replanteo inicial')",
      [projectId, P.contractor],
    );
    const progress = await as(
      P.admin,
      "select progress_percent::float p from public.projects where id = $1",
      [projectId],
    );
    assert.equal(progress.rows[0].p, 15);
    await expectError(
      P.owner,
      "insert into public.logbook_entries (project_id, author_id, title, description) values ($1,$2,'x','y')",
      [projectId, P.owner],
      "42501",
    );
    await expectError(
      P.owner,
      "update public.projects set progress_percent = 99 where id = $1",
      [projectId],
      "42501",
    );
  });

  it("los eventos son de solo anexar y el propietario solo ve los suyos", async () => {
    await expectError(P.admin, "update public.workflow_events set comment = 'x'", [], "42501");
    const own = await as(
      P.owner,
      "select count(*)::int n from public.workflow_events where project_id = $1 and visible_to_owner = false",
      [projectId],
    );
    assert.equal(own.rows[0].n, 0);
    const events = await as(
      P.admin,
      "select count(*)::int n from public.workflow_events where project_id = $1",
      [projectId],
    );
    assert.ok(events.rows[0].n >= 8);
  });

  it("gobernanza gestiona roles pero no ve documentos de expedientes", async () => {
    const docs = await as(P.gobernanza, "select count(*)::int n from public.documents");
    assert.equal(docs.rows[0].n, 0);
    const roles = await as(P.gobernanza, "select count(*)::int n from public.user_roles");
    assert.ok(roles.rows[0].n >= 13);
    await expectError(
      P.owner,
      "update public.profiles set status = 'suspended' where id = $1",
      [P.owner],
      "42501",
    );
  });
});
