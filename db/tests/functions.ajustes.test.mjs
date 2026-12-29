// Ajustes de permisos aprobados por el autor (migración 0011), uno por bloque.
// Como functions.test.mjs: cde_app con RLS, cada escenario en un savepoint que se revierte.
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { DOCUMENTOS, EMAILS, PERSONAS as P, PROYECTOS, VERSIONES } from "./fixtures/personas.mjs";
import { URL_APP, URL_OWNER, as, connect, expectError, inSavepoint } from "./lib/session.mjs";
import { companionDwg, fillStageSlots } from "./works.helpers.mjs";

const { P1, P2 } = PROYECTOS;
let db;
let lot6;
let villa2;
let seedRequest;

before(async () => {
  const owner = await connect(URL_OWNER);
  const { rows } = await owner.query(
    `select
       (select id from public.properties where property_code = 'DEMO-LOTE-006') as lot6,
       (select id from public.properties where property_code = 'DEMO-VILLA-002') as villa2,
       (select id from public.contractor_requests
         where request_type = 'inspeccion_topografica' and project_id = $1) as request`,
    [P1],
  );
  await owner.end();
  ({ lot6, villa2, request: seedRequest } = rows[0]);
  db = await connect(URL_APP);
  await db.query("begin");
});
after(async () => {
  await db?.query("rollback");
  await db?.end();
});

const scenario = (name, fn) => it(name, () => inSavepoint(db, fn));
const run = (who, sql, params = []) => as(db, who, sql, params);
const one = async (who, sql, params) => (await run(who, sql, params)).rows[0];
const fails = (who, sql, params, code) => expectError(db, who, sql, params, code);

const REVIEW = "select * from app.submit_workflow_review($1,$2,$3,$4,'Prueba')";
const RESOLVE = "select * from app.resolve_contractor_request($1, $2, $3)";
const REGISTER =
  "select app.register_document($1,$2,$3,$4,'Doc',null,false,'p.pdf','application/pdf',10,$5,$6) as r";
const ADD_VERSION =
  "select app.add_document_version($1,$2,'p2.pdf','application/pdf',10,$3,$4) as r";
const CREATE_PROJECT = "select * from app.create_project($1,null,$2,$3,$4)";
/** Contenido distinto en cada versión: una idéntica a la vigente se rechaza (0013). */
const hex = () => randomBytes(32).toString("hex");

/** Registra un documento nuevo y devuelve sus ids. */
async function register(who, projectId, category) {
  const documentId = randomUUID();
  const versionId = randomUUID();
  await run(who, REGISTER, [
    documentId,
    versionId,
    projectId,
    category,
    hex(),
    `${projectId}/${documentId}/${versionId}_p.pdf`,
  ]);
  // [0087] Un plano se sella con su DWG: se carga junto al PDF, como haría quien tramita.
  await companionDwg(txLike, who, projectId, documentId);
  return { documentId, versionId };
}

/** La transacción de este archivo con la forma que esperan los ayudantes de works.helpers. */
const txLike = {
  as: (userId, sql, params = []) => run(userId, sql, params),
  one: (userId, sql, params = []) => one(userId, sql, params),
};

/** Aprueba como Administración: en un plano de disciplina, dictamen y luego sello. */
async function approveAsAdmin(projectId, versionId, stage) {
  await run(P.admin_general, REVIEW, [projectId, versionId, stage, "aprobado"]);
  const state = await one(
    P.admin_general,
    "select cde_state from public.document_versions where id = $1",
    [versionId],
  );
  if (state.cde_state === "shared") {
    await run(P.admin_general, REVIEW, [projectId, versionId, stage, "aprobado"]);
  }
}

/** [0087] Carga (o marca «no aplica») los espacios que faltan de la etapa y los aprueba. */
async function completeStage(projectId, stage) {
  for (const doc of await fillStageSlots(txLike, projectId, P.arquitecto)) {
    await approveAsAdmin(projectId, doc.versionId, stage);
  }
}

/**
 * [0087] CDE-DEMO-002 como lo dejaría el arquitecto en la pantalla de espacios: el DWG de cada
 * plano y las demás hojas del juego ejecutivo cargadas y aprobadas, o «no aplica». Idempotente.
 */
async function prepareP2Slots() {
  const { rows } = await run(
    P.admin_general,
    "select id from public.documents where project_id = $1 and slot_key like 'tec_%_pdf' and cde_state <> 'archive'",
    [P2],
  );
  for (const row of rows) await companionDwg(txLike, P.admin_general, P2, row.id);
  for (const doc of await fillStageSlots(txLike, P2, P.admin_general)) {
    await approveAsAdmin(P2, doc.versionId, "planos_tecnicos");
  }
}

const phaseOf = async (projectId) =>
  (await one(P.admin_general, "select phase from public.projects where id = $1", [projectId]))
    .phase;
const versionState = async (versionId) =>
  (
    await one(P.admin_general, "select cde_state from public.document_versions where id = $1", [
      versionId,
    ])
  ).cde_state;
const newProject = (who, property) =>
  one(who, CREATE_PROJECT, [property, "Casa de prueba", "obra_nueva", EMAILS.arquitecto]);

/** Dictamen favorable de la disciplina y sello de Arquitectura (0083). */
async function approveDiscipline(persona, versionId) {
  await prepareP2Slots();
  await run(P[persona], REVIEW, [P2, versionId, "planos_tecnicos", "aprobado"]);
  await run(P.revision_tecnica, REVIEW, [P2, versionId, "planos_tecnicos", "aprobado"]);
}
async function approveDisciplines() {
  for (const [persona, versionId] of [
    ["electrica", VERSIONES.p2Electrico],
    ["hidrosanitaria", VERSIONES.p2Hidrosanitario],
    ["paisajismo", VERSIONES.p2Paisajismo],
  ]) {
    await approveDiscipline(persona, versionId);
  }
}
const approveArq = async (who = P.revision_tecnica) => {
  await prepareP2Slots();
  return run(who, REVIEW, [P2, VERSIONES.p2Arquitectonico, "planos_tecnicos", "aprobado"]);
};

// --- 1. Propietario: solo la versión vigente publicada --------------------------------

describe("1 · el propietario solo ve la versión vigente publicada", () => {
  scenario("no ve la v1 devuelta del anteproyecto ni ningún motivo de devolución", async () => {
    const { rows } = await run(
      P.propietario,
      "select id, cde_state, rejection_reason from public.document_versions",
    );
    assert.equal(
      rows.some((r) => r.id === VERSIONES.p2AnteproyectoV1),
      false,
    );
    assert.deepEqual(
      rows.filter((r) => r.cde_state !== "published" || r.rejection_reason !== null),
      [],
    );
    assert.ok(rows.some((r) => r.id === VERSIONES.p2AnteproyectoV2));
  });
  scenario(
    "sigue viendo el documento, pero no su versión sometida hasta que se publica",
    async () => {
      const project = await newProject(P.propietario, lot6);
      const letter = await register(P.arquitecto, project.id, "autorizacion");
      const sql = "select app.can_read_version($1) as v, app.can_read_document($2) as d";
      assert.deepEqual(await one(P.propietario, sql, [letter.versionId, letter.documentId]), {
        v: false,
        d: true,
      });
      await run(P.revision_tecnica, REVIEW, [
        project.id,
        letter.versionId,
        "autorizacion",
        "aprobado",
      ]);
      assert.equal((await one(P.propietario, sql, [letter.versionId, letter.documentId])).v, true);
    },
  );
  scenario("al subirse una v2, la v1 publicada deja de verse", async () => {
    const v2 = randomUUID();
    await run(P.admin_general, ADD_VERSION, [
      DOCUMENTOS.p2Anteproyecto,
      v2,
      hex(),
      `${P2}/${DOCUMENTOS.p2Anteproyecto}/${v2}_p2.pdf`,
    ]);
    const sql = "select app.can_read_version($1) as r";
    assert.equal((await one(P.propietario, sql, [VERSIONES.p2AnteproyectoV2])).r, false);
    assert.equal((await one(P.propietario, sql, [v2])).r, false, "la v2 aún no está publicada");
  });
  scenario("tampoco ve anotaciones de versiones que no puede leer", async () => {
    const notes = await run(
      P.propietario,
      "select document_version_id from public.document_annotations where id::text like 'e0000000-%'",
    );
    assert.deepEqual(
      notes.rows.map((r) => r.document_version_id),
      [VERSIONES.p2AnteproyectoV2],
    );
  });
});

// --- 2. Legal ---------------------------------------------------------------------------

describe("2 · Legal solo revisa documentos legales y cartas de autorización", () => {
  scenario("sobre un plano: CDE01 con mensaje claro, para cualquier decisión", async () => {
    for (const decision of ["aprobado", "devuelto", "comentado"]) {
      const result = await fails(
        P.legal,
        REVIEW,
        [P2, VERSIONES.p2Electrico, "legal", decision],
        "CDE01",
      );
      assert.match(result.message, /solo aplica a documentos legales o cartas de autorización/);
    }
    assert.equal(await versionState(VERSIONES.p2Electrico), "shared");
  });
  scenario("aprueba y publica un documento legal", async () => {
    const doc = await register(P.legal, P2, "legal");
    await run(P.legal, REVIEW, [P2, doc.versionId, "legal", "aprobado"]);
    assert.equal(await versionState(doc.versionId), "published");
  });
  scenario("en la etapa legal, quien no es Legal → 42501", async () => {
    const doc = await register(P.legal, P2, "legal");
    for (const persona of ["revision_tecnica", "electrica", "arquitecto"]) {
      await fails(P[persona], REVIEW, [P2, doc.versionId, "legal", "aprobado"], "42501");
    }
  });
  scenario("su visto bueno a la carta queda registrado; la publica Revisión Técnica", async () => {
    const project = await newProject(P.propietario, lot6);
    const letter = await register(P.arquitecto, project.id, "autorizacion");
    await run(P.legal, REVIEW, [project.id, letter.versionId, "legal", "aprobado"]);
    assert.equal(await versionState(letter.versionId), "shared");
    assert.equal(await phaseOf(project.id), "autorizacion_inicial");
    await run(P.revision_tecnica, REVIEW, [
      project.id,
      letter.versionId,
      "autorizacion",
      "aprobado",
    ]);
    assert.equal(await versionState(letter.versionId), "published");
    assert.equal(await phaseOf(project.id), "anteproyecto");
  });
  scenario("puede devolver la carta (vuelve a borrador)", async () => {
    const project = await newProject(P.propietario, lot6);
    const letter = await register(P.arquitecto, project.id, "autorizacion");
    await run(P.legal, REVIEW, [project.id, letter.versionId, "legal", "devuelto"]);
    assert.equal(await versionState(letter.versionId), "wip");
  });
});

// --- 3. Disciplinas antes de inicio de obra ----------------------------------------------

describe("3 · la etapa de planos técnicos se cierra sola cuando está completa (0012)", () => {
  const MISSING = "select app.stage_missing($1) as missing";
  const missing = async () => (await one(P.revision_tecnica, MISSING, [P2])).missing.join(" | ");

  scenario(
    "sin disciplinas aprobadas: la aprobación se registra pero la etapa no cierra",
    async () => {
      await approveArq();
      assert.equal(await phaseOf(P2), "planos_tecnicos");
      assert.equal(await versionState(VERSIONES.p2Arquitectonico), "published");
      const text = await missing();
      for (const name of ["Electricidad", "Hidrosanitaria", "Paisajismo"]) {
        assert.match(text, new RegExp(name));
      }
    },
  );
  scenario("con dos de tres disciplinas solo falta la tercera", async () => {
    await approveDiscipline("electrica", VERSIONES.p2Electrico);
    await approveDiscipline("hidrosanitaria", VERSIONES.p2Hidrosanitario);
    await approveArq();
    const text = await missing();
    assert.doesNotMatch(text, /Electricidad|Hidrosanitaria/);
    assert.match(text, /Paisajismo/);
    assert.equal(await phaseOf(P2), "planos_tecnicos");
  });
  scenario("completa en cualquier orden: la última aprobación cierra la etapa", async () => {
    await approveArq();
    await approveDisciplines();
    assert.equal(await phaseOf(P2), "inicio_obra");
    const event = await one(
      P.revision_tecnica,
      "select count(*)::int n from public.workflow_events where project_id = $1 and event_type = 'stage_completed' and metadata->>'stage' = 'planos_tecnicos'",
      [P2],
    );
    assert.equal(event.n, 1);
  });
  scenario("una versión nueva de un plano de disciplina hay que aprobarla otra vez", async () => {
    await approveDisciplines();
    const v2 = randomUUID();
    await run(P.arquitecto, ADD_VERSION, [
      DOCUMENTOS.p2Electrico,
      v2,
      hex(),
      `${P2}/${DOCUMENTOS.p2Electrico}/${v2}_p2.pdf`,
    ]);
    // El DWG de la hoja sube con el PDF: sin él al día no se sella.
    await companionDwg(txLike, P.arquitecto, P2, DOCUMENTOS.p2Electrico, { bump: true });
    await approveArq();
    assert.equal(await phaseOf(P2), "planos_tecnicos");
    assert.match(await missing(), /pendiente de revisión|Electricidad/);
    await run(P.electrica, REVIEW, [P2, v2, "planos_tecnicos", "aprobado"]);
    assert.match(await missing(), /dictamen favorable de Electricidad; falta el sello/);
    await run(P.revision_tecnica, REVIEW, [P2, v2, "planos_tecnicos", "aprobado"]);
    assert.equal(await phaseOf(P2), "inicio_obra");
  });
  scenario("un plano devuelto bloquea el cierre de la etapa (F2)", async () => {
    await approveDisciplines();
    const plan = await register(P.arquitecto, P2, "estructural");
    await run(P.revision_tecnica, REVIEW, [P2, plan.versionId, "planos_tecnicos", "devuelto"]);
    await approveArq();
    assert.equal(await phaseOf(P2), "planos_tecnicos");
    assert.match(await missing(), /devuelto/);
  });
  scenario("Revisión Técnica no sella un plano de disciplina sin su dictamen (0083)", async () => {
    await fails(
      P.revision_tecnica,
      REVIEW,
      [P2, VERSIONES.p2Electrico, "planos_tecnicos", "aprobado"],
      "CDE01",
    );
  });
  scenario(
    "Revisión Técnica puede devolver un plano ya aprobado por su disciplina (F4)",
    async () => {
      await approveDiscipline("electrica", VERSIONES.p2Electrico);
      assert.equal(await versionState(VERSIONES.p2Electrico), "published");
      await run(P.revision_tecnica, REVIEW, [
        P2,
        VERSIONES.p2Electrico,
        "planos_tecnicos",
        "devuelto",
      ]);
      assert.equal(await versionState(VERSIONES.p2Electrico), "wip");
    },
  );
  scenario("devolver o rechazar sin motivo no se acepta (F3)", async () => {
    await fails(
      P.revision_tecnica,
      "select * from app.submit_workflow_review($1,$2,$3,'devuelto','  ')",
      [P2, VERSIONES.p2Arquitectonico, "planos_tecnicos"],
      "CDE01",
    );
  });
  scenario(
    "el administrador dictamina por la disciplina y, con su dictamen, sella por Arquitectura",
    async () => {
      await prepareP2Slots();
      await run(P.admin_general, REVIEW, [
        P2,
        VERSIONES.p2Electrico,
        "planos_tecnicos",
        "aprobado",
      ]);
      assert.equal(await phaseOf(P2), "planos_tecnicos");
      const dept = await one(
        P.admin_general,
        `select d.slug from public.reviews r join public.departments d on d.id = r.department_id
       where r.document_version_id = $1`,
        [VERSIONES.p2Electrico],
      );
      assert.equal(dept.slug, "electrica");
      await run(P.hidrosanitaria, REVIEW, [
        P2,
        VERSIONES.p2Hidrosanitario,
        "planos_tecnicos",
        "aprobado",
      ]);
      await run(P.paisajismo, REVIEW, [P2, VERSIONES.p2Paisajismo, "planos_tecnicos", "aprobado"]);
      for (const versionId of [
        VERSIONES.p2Electrico,
        VERSIONES.p2Hidrosanitario,
        VERSIONES.p2Paisajismo,
      ]) {
        await run(P.admin_general, REVIEW, [P2, versionId, "planos_tecnicos", "aprobado"]);
        assert.equal(await versionState(versionId), "published");
      }
      await approveArq(P.admin_general);
      assert.equal(await phaseOf(P2), "inicio_obra");
    },
  );
  scenario(
    "[0087] con cada espacio cargado (o «no aplica») y aprobado, la etapa cierra",
    async () => {
      const project = await newProject(P.admin_general, villa2);
      const letter = await register(P.admin_general, project.id, "autorizacion");
      await run(P.revision_tecnica, REVIEW, [
        project.id,
        letter.versionId,
        "autorizacion",
        "aprobado",
      ]);
      assert.equal(await phaseOf(project.id), "anteproyecto");
      await completeStage(project.id, "anteproyecto");
      // R2.3: entre anteproyecto y planos técnicos, el Comité y el Directorio con su carta.
      await run(
        P.revision_tecnica,
        "select app.record_committee_recommendation($1, 'favorable', null)",
        [project.id],
      );
      const board = await register(P.admin_general, project.id, "carta_directorio");
      await run(P.admin_general, "select app.record_board_decision($1, 'aprobado', null, $2)", [
        project.id,
        board.documentId,
      ]);
      assert.equal(await phaseOf(project.id), "planos_tecnicos");
      // R2.4: el programa de áreas del ejecutivo (sin formulario digital: sin comparación).
      await run(P.arquitecto, "select app.declare_executive_areas($1, 300, 450)", [project.id]);
      await completeStage(project.id, "planos_tecnicos");
      assert.equal(await phaseOf(project.id), "inicio_obra");
    },
  );
  scenario("un solo anexo no cierra el anteproyecto (F1)", async () => {
    const project = await newProject(P.admin_general, villa2);
    const letter = await register(P.admin_general, project.id, "autorizacion");
    await run(P.revision_tecnica, REVIEW, [
      project.id,
      letter.versionId,
      "autorizacion",
      "aprobado",
    ]);
    const annex = await register(P.arquitecto, project.id, "anexos");
    await run(P.revision_tecnica, REVIEW, [
      project.id,
      annex.versionId,
      "anteproyecto",
      "aprobado",
    ]);
    assert.equal(await phaseOf(project.id), "anteproyecto");
  });
});

// --- 4. Contratista -----------------------------------------------------------------------

describe("4 · el contratista solo ve lo publicado y lo que él sube", () => {
  scenario("documentos de la obra activa que ve", async () => {
    const { rows } = await run(
      P.contratista,
      "select id from public.documents where id::text like 'c0000000-%' order by id",
    );
    assert.deepEqual(
      rows.map((r) => r.id.slice(-3)),
      ["101", "102", "103", "104", "106"],
      "sin el informe de inspección (105) ni el juego archivado (107)",
    );
  });
  scenario("un informe de inspección publicado tampoco lo ve", async () => {
    const report = await register(P.control_obras, P1, "inspeccion");
    await run(P.admin_general, REVIEW, [P1, report.versionId, "inicio_obra", "aprobado"]);
    assert.equal(await versionState(report.versionId), "published");
    const sql = "select app.can_read_document($1) as r";
    assert.equal((await one(P.contratista, sql, [report.documentId])).r, false);
    assert.equal((await one(P.mensura, sql, [report.documentId])).r, true);
  });
  scenario("de sus documentos ve todas las versiones; no marca los planos [0091]", async () => {
    const doc = await register(P.contratista, P1, "reporte");
    const v2 = randomUUID();
    await run(P.contratista, ADD_VERSION, [
      doc.documentId,
      v2,
      hex(),
      `${P1}/${doc.documentId}/${v2}_p2.pdf`,
    ]);
    const versions = await one(
      P.contratista,
      "select count(*)::int as n from public.document_versions where document_id = $1",
      [doc.documentId],
    );
    assert.equal(versions.n, 2);
    // Solo Costasur marca y comenta; el contratista responde (db/tests/comentarios.test.mjs).
    await fails(
      P.contratista,
      `insert into public.document_annotations (document_version_id, author_id, annotation_type, content)
         values ($1, $2, 'comment', 'Nota mía')`,
      [VERSIONES.p1Arquitectonico, P.contratista],
      "42501",
    );
  });
  scenario("no ve anotaciones internas ajenas ni puede anotar lo que no ve", async () => {
    const internal = await one(
      P.contratista,
      "select count(*)::int as n from public.document_annotations where visibility = 'internal' and author_id <> $1",
      [P.contratista],
    );
    assert.equal(internal.n, 0);
    await fails(
      P.contratista,
      `insert into public.document_annotations (document_version_id, author_id, annotation_type, content)
       values ($1, $2, 'comment', 'x')`,
      [VERSIONES.p1InformeInspeccion, P.contratista],
      "42501",
    );
  });
  scenario("si además tiene otra membresía interna, ve el expediente completo", async () => {
    await run(
      P.gobernanza,
      `insert into public.project_members (project_id, user_id, membership_role, status)
       values ($1, $2, 'observador', 'active')`,
      [P1, P.contratista],
    );
    assert.equal(
      (
        await one(P.contratista, "select app.can_read_document($1) as r", [
          DOCUMENTOS.p1InformeInspeccion,
        ])
      ).r,
      true,
    );
  });
});

// --- 5. Transiciones de solicitudes ------------------------------------------------------

describe("5 · resolve_contractor_request valida transiciones", () => {
  for (const final of ["rejected", "cancelled"]) {
    scenario(`${final} es definitiva → CDE01`, async () => {
      await run(P.control_obras, RESOLVE, [seedRequest, final, null]);
      for (const next of [
        "in_review",
        "scheduled",
        "approved",
        "completed",
        "rejected",
        "cancelled",
      ]) {
        const result = await fails(P.control_obras, RESOLVE, [seedRequest, next, null], "CDE01");
        assert.match(result.message, new RegExp(`está ${final}: no puede pasar a ${next}`));
      }
    });
  }
  scenario("completed es definitiva → CDE01", async () => {
    await run(P.control_obras, RESOLVE, [seedRequest, "scheduled", null]);
    await run(P.control_obras, RESOLVE, [seedRequest, "completed", null]);
    for (const next of ["approved", "scheduled", "in_review", "cancelled"]) {
      await fails(P.control_obras, RESOLVE, [seedRequest, next, null], "CDE01");
    }
  });
  scenario("repetir estado o saltar a completed → CDE01; no duplica inspecciones", async () => {
    await fails(P.control_obras, RESOLVE, [seedRequest, "completed", null], "CDE01");
    await run(P.control_obras, RESOLVE, [seedRequest, "scheduled", null]);
    await fails(P.admin_general, RESOLVE, [seedRequest, "scheduled", null], "CDE01");
    const inspections = await one(
      P.admin_general,
      "select count(*)::int as n from public.inspections where request_id = $1",
      [seedRequest],
    );
    assert.equal(inspections.n, 1);
  });
  scenario(
    "caminos válidos: en revisión → programada → completada; aprobada → completada",
    async () => {
      for (const status of ["in_review", "scheduled", "completed"]) {
        await run(P.control_obras, RESOLVE, [seedRequest, status, null]);
      }
      const request = await one(
        P.contratista,
        "select * from app.create_contractor_request($1, 'vaciado_hormigon', current_date, 'Losa')",
        [P1],
      );
      await run(P.control_obras, RESOLVE, [request.id, "approved", null]);
      const done = await one(P.control_obras, RESOLVE, [request.id, "completed", null]);
      assert.equal(done.status, "completed");
    },
  );
});

// --- 6. Helpers sin fugas ------------------------------------------------------------------

describe("6 · project_phase y project_of_version devuelven null sin acceso", () => {
  const sql = "select app.project_phase($1) as phase, app.project_of_version($2) as project";
  scenario("contratista sobre un expediente ajeno y anónimo → null", async () => {
    assert.deepEqual(await one(P.contratista, sql, [P2, VERSIONES.p2Electrico]), {
      phase: null,
      project: null,
    });
    assert.deepEqual(await one(null, sql, [P1, VERSIONES.p1Arquitectonico]), {
      phase: null,
      project: null,
    });
  });
  scenario("Gobernanza conoce la fase (ve expedientes) pero no las versiones", async () => {
    assert.deepEqual(await one(P.gobernanza, sql, [P2, VERSIONES.p2Electrico]), {
      phase: "planos_tecnicos",
      project: null,
    });
  });
  scenario("el propietario conoce la fase, pero no versiones que no puede leer", async () => {
    assert.deepEqual(await one(P.propietario, sql, [P2, VERSIONES.p2AnteproyectoV1]), {
      phase: "planos_tecnicos",
      project: null,
    });
    assert.equal((await one(P.propietario, sql, [P2, VERSIONES.p2AnteproyectoV2])).project, P2);
  });
  scenario("el arquitecto designado (pendiente) conoce la fase para subir la carta", async () => {
    const project = await newProject(P.propietario, lot6);
    assert.equal(
      (await one(P.arquitecto, "select app.project_phase($1) as p", [project.id])).p,
      "autorizacion_inicial",
    );
    await register(P.arquitecto, project.id, "autorizacion");
  });
});

// --- 7. Código del activo -----------------------------------------------------------------

describe("7 · properties.property_code es inmutable", () => {
  scenario("cambiarlo → CDE01 con mensaje claro, también para el administrador", async () => {
    for (const persona of ["gobernanza", "admin_general"]) {
      const result = await fails(
        P[persona],
        "update public.properties set property_code = 'OTRO-001' where property_code = 'DEMO-LOTE-007'",
        [],
        "CDE01",
      );
      assert.match(result.message, /DEMO-LOTE-007 es permanente/);
    }
  });
  scenario("las demás correcciones siguen permitidas, aunque el SET repita el código", async () => {
    const result = await run(
      P.gobernanza,
      "update public.properties set property_code = property_code, sector = 'Norte II' where property_code = 'DEMO-LOTE-007'",
    );
    assert.equal(result.rowCount, 1);
  });
});
