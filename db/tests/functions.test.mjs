// Pruebas de borde de cada función del esquema app (gates del workflow y helpers).
// Cada escenario corre como cde_app (RLS activo) dentro de un savepoint que se revierte,
// así que los escenarios no dependen unos de otros ni del orden.
// Códigos: 42501 no autorizado · CDE01 regla de workflow · CDE04 no existe ·
//          23505 duplicado · 23514 restricción CHECK · 22P02 texto inválido.
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  DOCUMENTOS,
  EMAILS,
  PENDIENTE,
  PERSONAS as P,
  PROYECTOS,
  VERSIONES,
} from "./fixtures/personas.mjs";
import { completeRegistrationSql } from "./lib/registration.mjs";
import { URL_APP, URL_OWNER, as, connect, expectError, inSavepoint } from "./lib/session.mjs";
import { companionDwg, fillStageSlots } from "./works.helpers.mjs";

const { P1, P2 } = PROYECTOS;
let db;
let lot6; // DEMO-LOTE-006: lote vacío del propietario
let villa2; // DEMO-VILLA-002: sin propietario
let seedRequest; // solicitud de inspección topográfica del seed (CDE-DEMO-001)

before(async () => {
  const owner = await connect(URL_OWNER);
  const ids = await owner.query(`
    select
      (select id from public.properties where property_code = 'DEMO-LOTE-006') as lot6,
      (select id from public.properties where property_code = 'DEMO-VILLA-002') as villa2,
      (select id from public.contractor_requests where request_type = 'inspeccion_topografica'
         and project_id = '${P1}') as request`);
  await owner.end();
  ({ lot6, villa2, request: seedRequest } = ids.rows[0]);
  db = await connect(URL_APP);
  await db.query("begin");
});
after(async () => {
  await db?.query("rollback");
  await db?.end();
});

// --- Utilidades --------------------------------------------------------------------

const scenario = (name, fn) => it(name, () => inSavepoint(db, fn));
const run = (who, sql, params = []) => as(db, who, sql, params);
const fails = (who, sql, params, code) => expectError(db, who, sql, params, code);
// Ejecuta y conserva el efecto dentro del escenario (si falla, la prueba falla).
const works = (who, sql, params) => run(who, sql, params);
const one = async (who, sql, params) => (await run(who, sql, params)).rows[0];

const suspend = (userId) =>
  run(P.gobernanza, "update public.profiles set status = 'suspended' where id = $1", [userId]);
const revoke = (userId, projectId) =>
  run(
    P.gobernanza,
    "update public.project_members set status = 'revoked' where user_id = $1 and project_id = $2",
    [userId, projectId],
  );
const phaseOf = async (projectId) =>
  (await one(P.admin_general, "select phase from public.projects where id = $1", [projectId]))
    .phase;

const REGISTER =
  "select app.register_document($1,$2,$3,$4,$5,null,$6,'prueba.pdf','application/pdf',$7,$8,$9,$10) as r";
/** Parámetros de app.register_document con valores válidos por defecto. */
function registerParams(projectId, category, overrides = {}) {
  const documentId = overrides.documentId ?? randomUUID();
  const versionId = overrides.versionId ?? randomUUID();
  return {
    documentId,
    versionId,
    params: [
      documentId,
      versionId,
      projectId,
      category,
      overrides.title ?? "Documento de prueba",
      overrides.visible ?? false,
      overrides.size ?? 1024,
      // Cada versión con contenido propio: una idéntica a la vigente se rechaza (0013).
      overrides.checksum ?? randomBytes(32).toString("hex"),
      overrides.path ?? `${projectId}/${documentId}/${versionId}_prueba.pdf`,
      overrides.submit ?? true,
    ],
  };
}

const ADD_VERSION =
  "select app.add_document_version($1,$2,'prueba_v.pdf','application/pdf',2048,$3,$4,$5) as r";
function addVersionParams(projectId, documentId, overrides = {}) {
  const versionId = overrides.versionId ?? randomUUID();
  return {
    versionId,
    params: [
      documentId,
      versionId,
      // Cada versión con contenido propio: una idéntica a la vigente se rechaza (0013).
      overrides.checksum ?? randomBytes(32).toString("hex"),
      overrides.path ?? `${projectId}/${documentId}/${versionId}_prueba_v.pdf`,
      overrides.submit ?? true,
    ],
  };
}

const REVIEW = "select * from app.submit_workflow_review($1,$2,$3,$4,$5)";
const review = (projectId, versionId, stage, decision, comment = "Prueba") => [
  projectId,
  versionId,
  stage,
  decision,
  comment,
];

/** La transacción de este archivo con la forma que esperan los ayudantes de works.helpers. */
const txLike = {
  as: (userId, sql, params = []) => run(userId, sql, params),
  one: (userId, sql, params = []) => one(userId, sql, params),
};

/**
 * [0087] CDE-DEMO-002 como lo dejaría el arquitecto en la pantalla de espacios: el DWG de cada
 * plano (se sella el PDF solo con su DWG) y las demás hojas del juego ejecutivo cargadas y
 * aprobadas, o marcadas «no aplica». Los planos sembrados quedan para que la prueba los revise.
 */
async function prepareP2Slots() {
  const { rows } = await run(
    P.admin_general,
    "select id from public.documents where project_id = $1 and slot_key like 'tec_%_pdf' and cde_state <> 'archive'",
    [P2],
  );
  for (const row of rows) await companionDwg(txLike, P.admin_general, P2, row.id);
  for (const doc of await fillStageSlots(txLike, P2, P.admin_general)) {
    await run(P.admin_general, REVIEW, review(P2, doc.versionId, "planos_tecnicos", "aprobado"));
    const state = await one(
      P.admin_general,
      "select cde_state from public.document_versions where id = $1",
      [doc.versionId],
    );
    if (state.cde_state === "shared") {
      await run(P.admin_general, REVIEW, review(P2, doc.versionId, "planos_tecnicos", "aprobado"));
    }
  }
}

/**
 * Las tres disciplinas de CDE-DEMO-002 dan su dictamen favorable y Arquitectura sella cada
 * plano (0083: solo Arquitectura sella).
 */
async function approveDisciplines() {
  await prepareP2Slots();
  const plans = [
    ["electrica", VERSIONES.p2Electrico],
    ["hidrosanitaria", VERSIONES.p2Hidrosanitario],
    ["paisajismo", VERSIONES.p2Paisajismo],
  ];
  for (const [persona, versionId] of plans) {
    await run(P[persona], REVIEW, review(P2, versionId, "planos_tecnicos", "aprobado"));
    await run(P.revision_tecnica, REVIEW, review(P2, versionId, "planos_tecnicos", "aprobado"));
  }
}

/** Lleva CDE-DEMO-002 a inicio de obra: aprueban las disciplinas y luego Revisión Técnica. */
const toInicioObra = async () => {
  await approveDisciplines();
  return run(
    P.revision_tecnica,
    REVIEW,
    review(P2, VERSIONES.p2Arquitectonico, "planos_tecnicos", "aprobado"),
  );
};

const CREATE_PROJECT = "select * from app.create_project($1,$2,$3,$4,$5)";

// --- Cobertura ------------------------------------------------------------------------

const COVERED = [
  "add_document_version",
  "authorize_contractor",
  "can_access_project",
  "can_govern",
  "can_manage_role",
  "can_read_document",
  "can_read_inventory",
  "can_read_version",
  "can_see_internal",
  "can_upload_category",
  "create_contractor_request",
  "create_project",
  "current_user_id",
  "has_project_role",
  "has_role",
  "is_admin",
  "is_control",
  "is_governance",
  "is_property_owner",
  "list_demo_personas",
  "me",
  "project_of_version",
  "project_phase",
  "register_document",
  "resolve_contractor_request",
  "set_project_status",
  "sees_all_documents",
  "shares_project_with",
  "submit_document_version",
  "submit_workflow_review",
];

describe("cobertura", () => {
  it("toda función app.* tiene pruebas de borde aquí", async (t) => {
    const { rows } = await db.query(`
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'app' order by 1`);
    const names = rows.map((r) => r.proname);
    for (const name of names.filter((n) => !COVERED.includes(n))) {
      t.todo(`añadir pruebas de borde para app.${name}`);
    }
    assert.deepEqual(
      COVERED.filter((n) => !names.includes(n)),
      [],
      "funciones cubiertas que ya no existen",
    );
  });

  it("cde_app puede ejecutar las funciones app.* pero no las internal.*", async () => {
    const { rows } = await db.query(`
      select n.nspname, bool_and(has_function_privilege('cde_app', p.oid, 'execute')) as all_exec,
             bool_or(has_function_privilege('cde_app', p.oid, 'execute')) as any_exec
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('app', 'internal') group by 1 order by 1`);
    const bySchema = Object.fromEntries(rows.map((r) => [r.nspname, r]));
    assert.equal(bySchema.app.all_exec, true);
    assert.equal(
      (await db.query("select has_schema_privilege('internal', 'usage') as u")).rows[0].u,
      false,
    );
  });

  it("toda función SECURITY DEFINER de app fija search_path", async () => {
    const { rows } = await db.query(`
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('app', 'internal') and p.prosecdef
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`);
    assert.deepEqual(rows, []);
  });
});

// --- Identidad -------------------------------------------------------------------------

describe("app.current_user_id", () => {
  scenario("sin sesión devuelve null", async () => {
    assert.equal((await one(null, "select app.current_user_id() as id")).id, null);
  });
  scenario("con una persona activa devuelve su id", async () => {
    assert.equal((await one(P.legal, "select app.current_user_id() as id")).id, P.legal);
  });
  scenario("un perfil suspendido no tiene identidad [0010]", async () => {
    await suspend(P.arquitecto);
    assert.equal((await one(P.arquitecto, "select app.current_user_id() as id")).id, null);
  });
  scenario("un perfil pendiente o inexistente no tiene identidad [0010]", async () => {
    assert.equal((await one(PENDIENTE, "select app.current_user_id() as id")).id, null);
    assert.equal((await one(randomUUID(), "select app.current_user_id() as id")).id, null);
  });
  scenario("un app.user_id que no es UUID falla (22P02)", async () => {
    await db.query("select set_config('app.user_id', 'no-es-uuid', true)");
    await assert.rejects(db.query("select app.current_user_id()"), { code: "22P02" });
  });
});

describe("helpers de rol (has_role, is_admin, is_governance, can_govern, can_read_inventory)", () => {
  const truth = {
    admin_general: { is_admin: true, is_governance: false, can_govern: true, inventory: true },
    gobernanza: { is_admin: false, is_governance: true, can_govern: true, inventory: true },
    control_obras: { is_admin: false, is_governance: false, can_govern: false, inventory: true },
    propietario: { is_admin: false, is_governance: false, can_govern: false, inventory: false },
    arquitecto: { is_admin: false, is_governance: false, can_govern: false, inventory: false },
    legal: { is_admin: false, is_governance: false, can_govern: false, inventory: true },
  };
  for (const [persona, expected] of Object.entries(truth)) {
    scenario(`${persona}: ${JSON.stringify(expected)}`, async () => {
      const row = await one(
        P[persona],
        `select app.is_admin() as is_admin, app.is_governance() as is_governance,
                app.can_govern() as can_govern, app.can_read_inventory() as inventory`,
      );
      assert.deepEqual(row, expected);
    });
  }
  scenario("has_role: el rol propio sí, uno ajeno no", async () => {
    const row = await one(
      P.electrica,
      "select app.has_role('electrica') as own, app.has_role('admin_general') as other",
    );
    assert.deepEqual(row, { own: true, other: false });
  });
  scenario("has_role: un rol desactivado deja de contar", async () => {
    await run(P.gobernanza, "update public.user_roles set is_active = false where user_id = $1", [
      P.electrica,
    ]);
    assert.equal((await one(P.electrica, "select app.has_role('electrica') as r")).r, false);
  });
  scenario("has_role: persona suspendida → false", async () => {
    await suspend(P.control_obras);
    const row = await one(
      P.control_obras,
      "select app.has_role('control_obras') as r, app.can_read_inventory() as i",
    );
    assert.deepEqual(row, { r: false, i: false });
  });
});

describe("app.can_manage_role [0010]", () => {
  scenario("admin gestiona admin_general; Gobernanza no; nadie más gestiona roles", async () => {
    const sql =
      "select app.can_manage_role('admin_general') as admin, app.can_manage_role('legal') as legal";
    assert.deepEqual(await one(P.admin_general, sql), { admin: true, legal: true });
    assert.deepEqual(await one(P.gobernanza, sql), { admin: false, legal: true });
    assert.deepEqual(await one(P.arquitecto, sql), { admin: false, legal: false });
  });
});

describe("helpers de expediente", () => {
  scenario(
    "has_project_role: rol correcto sí; otro rol, otro expediente o revocado no",
    async () => {
      const sql = "select app.has_project_role($1, $2) as r";
      assert.equal((await one(P.arquitecto, sql, [P2, "arquitecto"])).r, true);
      assert.equal((await one(P.arquitecto, sql, [P2, "contratista"])).r, false);
      assert.equal((await one(P.contratista, sql, [P2, "contratista"])).r, false);
      await revoke(P.arquitecto, P2);
      assert.equal((await one(P.arquitecto, sql, [P2, "arquitecto"])).r, false);
    },
  );
  scenario("has_project_role: persona suspendida → false [0010]", async () => {
    await suspend(P.contratista);
    assert.equal(
      (await one(P.contratista, "select app.has_project_role($1, 'contratista') as r", [P1])).r,
      false,
    );
  });
  scenario("can_access_project y can_see_internal por persona", async () => {
    const sql = "select app.can_access_project($1) as access, app.can_see_internal($1) as internal";
    assert.deepEqual(await one(P.propietario, sql, [P2]), { access: true, internal: false });
    assert.deepEqual(await one(P.arquitecto, sql, [P2]), { access: true, internal: true });
    assert.deepEqual(await one(P.contratista, sql, [P2]), { access: false, internal: false });
    assert.deepEqual(await one(P.admin_general, sql, [randomUUID()]), {
      access: true,
      internal: true,
    });
    assert.deepEqual(await one(P.gobernanza, sql, [P1]), { access: false, internal: false });
  });
  scenario("can_access_project: persona suspendida pierde el acceso [0010]", async () => {
    await suspend(P.propietario);
    assert.equal(
      (await one(P.propietario, "select app.can_access_project($1) as r", [P1])).r,
      false,
    );
  });
  scenario("is_control: Control con membresía sí; sin membresía o sin rol no", async () => {
    const sql = "select app.is_control($1) as r";
    assert.equal((await one(P.control_obras, sql, [P1])).r, true);
    assert.equal((await one(P.arquitecto, sql, [P1])).r, false);
    assert.equal((await one(P.admin_general, sql, [P1])).r, true);
    await revoke(P.control_obras, P1);
    assert.equal((await one(P.control_obras, sql, [P1])).r, false);
  });
  scenario("project_phase y project_of_version", async () => {
    const row = await one(
      P.legal,
      "select app.project_phase($1) as p1, app.project_phase($2) as p2, app.project_phase($3) as none, app.project_of_version($4) as of_version, app.project_of_version($3) as none_version",
      [P1, P2, randomUUID(), VERSIONES.p2Electrico],
    );
    assert.deepEqual(row, {
      p1: "obra_activa",
      p2: "planos_tecnicos",
      none: null,
      of_version: P2,
      none_version: null,
    });
  });
  scenario("is_property_owner: solo el titular del activo", async () => {
    const sql = "select app.is_property_owner($1) as r";
    assert.equal((await one(P.propietario, sql, [lot6])).r, true);
    assert.equal((await one(P.propietario, sql, [villa2])).r, false);
    assert.equal((await one(P.admin_general, sql, [lot6])).r, false);
  });
  scenario("shares_project_with: solo con membresías activas en común", async () => {
    const sql = "select app.shares_project_with($1) as r";
    assert.equal((await one(P.propietario, sql, [P.arquitecto])).r, true);
    assert.equal((await one(P.mensura, sql, [P.contratista])).r, true);
    assert.equal((await one(P.gobernanza, sql, [P.propietario])).r, false);
    await revoke(P.contratista, P1);
    assert.equal((await one(P.mensura, sql, [P.contratista])).r, false);
  });
  scenario("can_read_document: el propietario solo lee lo marcado visible", async () => {
    const sql = "select app.can_read_document($1) as r";
    assert.equal((await one(P.propietario, sql, [DOCUMENTOS.p2Carta])).r, true);
    assert.equal((await one(P.propietario, sql, [DOCUMENTOS.p2Electrico])).r, false);
    assert.equal((await one(P.propietario, sql, [DOCUMENTOS.p1InformeInspeccion])).r, false);
    assert.equal((await one(P.contratista, sql, [DOCUMENTOS.p2Carta])).r, false);
    assert.equal((await one(P.gobernanza, sql, [DOCUMENTOS.p1Arquitectonico])).r, false);
    assert.equal((await one(P.legal, sql, [randomUUID()])).r, false);
  });
});

describe("app.can_upload_category", () => {
  // [persona, expediente, categoría, ¿puede?]  P1 = obra activa · P2 = planos técnicos
  const cases = [
    ["arquitecto", P2, "arquitectonico", true],
    ["arquitecto", P2, "memoria_descriptiva", true],
    ["arquitecto", P2, "anteproyecto", false], // fase ya superada
    ["arquitecto", P2, "autorizacion", false],
    ["arquitecto", P1, "arquitectonico", false], // obra activa
    ["arquitecto", P1, "cad", true],
    ["propietario", P2, "autorizacion", false], // fuera de autorización inicial
    ["propietario", P1, "otro", false],
    ["contratista", P1, "fotografia", true],
    ["contratista", P1, "reporte", true],
    ["contratista", P1, "licencia", false],
    ["contratista", P1, "inicio_obra", false], // la obra ya está activa
    ["contratista", P2, "otro", false], // no es miembro
    ["control_obras", P1, "licencia", true],
    ["control_obras", P2, "licencia", true],
    ["control_obras", P2, "inspeccion", false], // solo en obra activa
    ["legal", P2, "legal", true],
    ["revision_tecnica", P2, "electrico", false],
    ["mensura", P2, "otro", false], // no es miembro de P2
    ["gobernanza", P2, "otro", false],
    ["admin_general", P2, "categoria_inventada", true], // el administrador puede todo
    ["arquitecto", P2, "categoria_inventada", false],
  ];
  for (const [persona, project, category, expected] of cases) {
    const label = project === P1 ? "CDE-DEMO-001" : "CDE-DEMO-002";
    scenario(`${persona} · ${label} · ${category} → ${expected ? "sí" : "no"}`, async () => {
      const row = await one(P[persona], "select app.can_upload_category($1, $2) as r", [
        project,
        category,
      ]);
      assert.equal(row.r, expected);
    });
  }
  scenario("expediente inexistente → no (salvo administrador)", async () => {
    const sql = "select app.can_upload_category($1, 'otro') as r";
    assert.equal((await one(P.arquitecto, sql, [randomUUID()])).r, false);
  });
});

// --- Sesión ---------------------------------------------------------------------------

describe("app.me y app.list_demo_personas", () => {
  scenario("me devuelve perfil y roles activos, sin hash de contraseña [0010]", async () => {
    const { me } = await one(P.electrica, "select app.me() as me");
    assert.equal(me.profile.id, P.electrica);
    assert.equal("password_hash" in me.profile, false);
    assert.deepEqual(
      me.roles.map((r) => [r.role_key, r.department_slug]),
      [["electrica", "electrica"]],
    );
  });
  scenario("me sin sesión o con perfil suspendido → null", async () => {
    assert.equal((await one(null, "select app.me() as me")).me, null);
    await suspend(P.legal);
    assert.equal((await one(P.legal, "select app.me() as me")).me, null);
  });
  scenario("me no lista roles desactivados", async () => {
    await run(P.gobernanza, "update public.user_roles set is_active = false where user_id = $1", [
      P.mensura,
    ]);
    assert.deepEqual((await one(P.mensura, "select app.me() as me")).me.roles, []);
  });
  scenario("list_demo_personas: 13 personas demo activas, sin perfiles pendientes", async () => {
    const { list } = await one(null, "select app.list_demo_personas() as list");
    assert.equal(list.length, 13);
    assert.equal(
      list.some((p) => p.id === PENDIENTE),
      false,
    );
    assert.equal(
      list.every((p) => !("password_hash" in p)),
      true,
    );
  });
  scenario("list_demo_personas excluye a quien se suspende", async () => {
    await suspend(P.seguridad);
    const { list } = await one(null, "select app.list_demo_personas() as list");
    assert.equal(list.length, 12);
    assert.equal(
      list.some((p) => p.id === P.seguridad),
      false,
    );
  });
});

// --- Expedientes ------------------------------------------------------------------------

describe("app.create_project", () => {
  const params = (property, overrides = {}) => [
    property,
    overrides.code ?? null,
    overrides.title ?? "Casa en el lote 6",
    overrides.type ?? "obra_nueva",
    overrides.architect ?? EMAILS.arquitecto,
  ];

  scenario("sin sesión → 42501", async () => {
    await fails(null, CREATE_PROJECT, params(lot6), "42501");
  });
  scenario("activo inexistente → CDE04", async () => {
    await fails(P.propietario, CREATE_PROJECT, params(randomUUID()), "CDE04");
  });
  scenario("activo de otro titular o sin titular → 42501", async () => {
    await fails(P.propietario, CREATE_PROJECT, params(villa2), "42501");
    await fails(P.arquitecto, CREATE_PROJECT, params(lot6), "42501");
    await fails(P.gobernanza, CREATE_PROJECT, params(lot6), "42501");
  });
  scenario("activo archivado → CDE01", async () => {
    await run(P.gobernanza, "update public.properties set status = 'archived' where id = $1", [
      lot6,
    ]);
    await fails(P.propietario, CREATE_PROJECT, params(lot6), "CDE01");
  });
  scenario("título vacío → CDE01", async () => {
    await fails(P.propietario, CREATE_PROJECT, params(lot6, { title: "   " }), "CDE01");
  });
  scenario("profesional inexistente, sin rol, suspendido o pendiente → CDE01", async () => {
    // 0085: el correo puede ser del arquitecto o del contratista; otros roles no.
    for (const email of [
      "nadie@costasur.com",
      "legal.demo@costasur.com",
      "arquitecta.invitada@costasur.com",
    ]) {
      await fails(P.propietario, CREATE_PROJECT, params(lot6, { architect: email }), "CDE01");
    }
    await suspend(P.arquitecto);
    await fails(P.propietario, CREATE_PROJECT, params(lot6), "CDE01");
  });
  scenario("tipo de proyecto inválido → 23514", async () => {
    await fails(P.propietario, CREATE_PROJECT, params(lot6, { type: "especulativo" }), "23514");
  });
  scenario("código de expediente duplicado → 23505", async () => {
    await fails(P.propietario, CREATE_PROJECT, params(lot6, { code: "CDE-DEMO-001" }), "23505");
  });
  scenario("propietario suspendido → 42501 [0010]", async () => {
    await suspend(P.propietario);
    await fails(P.propietario, CREATE_PROJECT, params(lot6), "42501");
  });
  scenario(
    "feliz: correo sin normalizar; arquitecto pendiente; un solo expediente abierto por activo",
    async () => {
      const first = await one(
        P.propietario,
        CREATE_PROJECT,
        params(lot6, { architect: "  ARCHITECT.demo@costasur.com " }),
      );
      // 0084: con un expediente abierto no se abre otro (los cambios van por «Solicitudes»).
      await fails(P.propietario, CREATE_PROJECT, params(lot6, { type: "anexo" }), "CDE01");
      const members = await run(
        P.admin_general,
        "select membership_role, status from public.project_members where project_id = $1 and membership_role in ('propietario', 'arquitecto') order by 1",
        [first.id],
      );
      assert.deepEqual(members.rows, [
        { membership_role: "arquitecto", status: "pending" },
        { membership_role: "propietario", status: "active" },
      ]);
    },
  );
  scenario(
    "el administrador abre un expediente sobre un activo sin titular y queda como propietario",
    async () => {
      const project = await one(P.admin_general, CREATE_PROJECT, params(villa2));
      const member = await one(
        P.admin_general,
        "select user_id from public.project_members where project_id = $1 and membership_role = 'propietario'",
        [project.id],
      );
      assert.equal(member.user_id, P.admin_general);
    },
  );
});

// --- Documentos ---------------------------------------------------------------------------

describe("app.register_document", () => {
  scenario("sin sesión → 42501", async () => {
    await fails(null, REGISTER, registerParams(P2, "arquitectonico").params, "42501");
  });
  scenario("no miembro, rol equivocado o fase equivocada → 42501", async () => {
    await fails(P.contratista, REGISTER, registerParams(P2, "otro").params, "42501");
    await fails(P.propietario, REGISTER, registerParams(P2, "arquitectonico").params, "42501");
    await fails(P.arquitecto, REGISTER, registerParams(P2, "anteproyecto").params, "42501");
    await fails(P.gobernanza, REGISTER, registerParams(P2, "otro").params, "42501");
  });
  scenario(
    "categoría inexistente → 42501 (nadie salvo admin; el admin choca con el CHECK)",
    async () => {
      await fails(P.arquitecto, REGISTER, registerParams(P2, "inventada").params, "42501");
      await fails(P.admin_general, REGISTER, registerParams(P2, "inventada").params, "23514");
    },
  );
  scenario("ruta de almacenamiento de otro expediente o documento → CDE01", async () => {
    const other = registerParams(P2, "arquitectonico");
    await fails(
      P.arquitecto,
      REGISTER,
      registerParams(P2, "arquitectonico", { path: `${P1}/${other.documentId}/x_prueba.pdf` })
        .params,
      "CDE01",
    );
  });
  scenario("ruta con .. o sin el id de versión → 23514 [0010]", async () => {
    const documentId = randomUUID();
    const versionId = randomUUID();
    for (const path of [
      `${P2}/${documentId}/../../etc/passwd`,
      `${P2}/${documentId}/${versionId}_a/../../b.pdf`,
      `${P2}/${documentId}/otro_nombre.pdf`,
      `${P2}/${documentId}/${versionId}_a\\..\\b.pdf`,
    ]) {
      await fails(
        P.arquitecto,
        REGISTER,
        registerParams(P2, "arquitectonico", { documentId, versionId, path }).params,
        "23514",
      );
    }
  });
  scenario("sha256 no hexadecimal o tamaño negativo → 23514 [0010]", async () => {
    await fails(
      P.arquitecto,
      REGISTER,
      registerParams(P2, "arquitectonico", { checksum: "x" }).params,
      "23514",
    );
    await fails(
      P.arquitecto,
      REGISTER,
      registerParams(P2, "arquitectonico", { checksum: "A".repeat(64) }).params,
      "23514",
    );
    await fails(
      P.arquitecto,
      REGISTER,
      registerParams(P2, "arquitectonico", { size: -1 }).params,
      "23514",
    );
  });
  scenario("id de documento o de versión duplicado → 23505", async () => {
    await fails(
      P.arquitecto,
      REGISTER,
      registerParams(P2, "arquitectonico", { documentId: DOCUMENTOS.p2Electrico }).params,
      "23505",
    );
    await fails(
      P.arquitecto,
      REGISTER,
      registerParams(P2, "arquitectonico", { versionId: VERSIONES.p2Electrico }).params,
      "23505",
    );
  });
  scenario("arquitecto suspendido → 42501 [0010]", async () => {
    await suspend(P.arquitecto);
    await fails(P.arquitecto, REGISTER, registerParams(P2, "arquitectonico").params, "42501");
  });
  scenario("feliz: v1 vigente, sometida o borrador según p_submit; evento registrado", async () => {
    const shared = registerParams(P2, "estructural");
    const { r } = await one(P.arquitecto, REGISTER, shared.params);
    assert.equal(r.version.version_number, 1);
    assert.equal(r.document.current_version_id, shared.versionId);
    assert.equal(r.document.cde_state, "shared");
    const draft = registerParams(P2, "climatizacion", { submit: false });
    assert.equal((await one(P.arquitecto, REGISTER, draft.params)).r.version.cde_state, "wip");
    const events = await one(
      P.admin_general,
      "select count(*)::int as n from public.workflow_events where entity_id = $1 and event_type = 'document_registered'",
      [shared.documentId],
    );
    assert.equal(events.n, 1);
  });
  scenario(
    "la carta de autorización siempre es visible al propietario; el arquitecto pendiente puede subirla",
    async () => {
      const project = await one(P.propietario, CREATE_PROJECT, [
        lot6,
        null,
        "Casa",
        "obra_nueva",
        EMAILS.arquitecto,
      ]);
      const letter = registerParams(project.id, "autorizacion", { visible: false });
      const { r } = await one(P.arquitecto, REGISTER, letter.params);
      assert.equal(r.document.visible_to_owner, true);
      await fails(
        P.arquitecto,
        REGISTER,
        registerParams(project.id, "anteproyecto").params,
        "42501",
      );
      await fails(
        P.contratista,
        REGISTER,
        registerParams(project.id, "autorizacion").params,
        "42501",
      );
      await works(P.propietario, REGISTER, registerParams(project.id, "autorizacion").params);
    },
  );
});

describe("app.add_document_version", () => {
  const arq = DOCUMENTOS.p2Arquitectonico;
  scenario("sin sesión → 42501; documento inexistente → CDE04", async () => {
    await fails(null, ADD_VERSION, addVersionParams(P2, arq).params, "42501");
    await fails(P.arquitecto, ADD_VERSION, addVersionParams(P2, randomUUID()).params, "CDE04");
  });
  scenario("documento archivado → CDE01", async () => {
    await fails(
      P.admin_general,
      ADD_VERSION,
      addVersionParams(P1, "c0000000-0000-4000-8000-000000000107").params,
      "CDE01",
    );
  });
  scenario("rol o fase equivocados → 42501", async () => {
    await fails(P.propietario, ADD_VERSION, addVersionParams(P2, arq).params, "42501");
    await fails(P.revision_tecnica, ADD_VERSION, addVersionParams(P2, arq).params, "42501");
    // El anteproyecto ya está aprobado y el expediente está en planos técnicos.
    await fails(
      P.arquitecto,
      ADD_VERSION,
      addVersionParams(P2, DOCUMENTOS.p2Anteproyecto).params,
      "42501",
    );
  });
  scenario("ruta de otro documento → CDE01; id de versión duplicado → 23505", async () => {
    await fails(
      P.arquitecto,
      ADD_VERSION,
      addVersionParams(P2, arq, { path: `${P2}/${DOCUMENTOS.p2Electrico}/x_a.pdf` }).params,
      "CDE01",
    );
    await fails(
      P.arquitecto,
      ADD_VERSION,
      addVersionParams(P2, arq, { versionId: VERSIONES.p2Electrico }).params,
      "23505",
    );
  });
  scenario("feliz: v2 pasa a vigente y la v1 deja de poder revisarse", async () => {
    const v2 = addVersionParams(P2, arq, { submit: false });
    const { r } = await one(P.arquitecto, ADD_VERSION, v2.params);
    assert.equal(r.version.version_number, 2);
    assert.equal(r.document.current_version_id, v2.versionId);
    assert.equal(r.document.cde_state, "wip");
    await fails(
      P.revision_tecnica,
      REVIEW,
      review(P2, VERSIONES.p2Arquitectonico, "planos_tecnicos", "aprobado"),
      "CDE01",
    );
    const v3 = addVersionParams(P2, arq);
    assert.equal((await one(P.arquitecto, ADD_VERSION, v3.params)).r.version.version_number, 3);
  });
  scenario(
    "mismo contenido que la vigente → CDE01; el de una versión anterior sí vale",
    async () => {
      const v2 = addVersionParams(P2, arq, { checksum: "b".repeat(64) });
      await run(P.arquitecto, ADD_VERSION, v2.params);
      const same = addVersionParams(P2, arq, { checksum: "b".repeat(64) });
      await fails(P.arquitecto, ADD_VERSION, same.params, "CDE01");
      const v3 = addVersionParams(P2, arq, { checksum: "c".repeat(64) });
      await run(P.arquitecto, ADD_VERSION, v3.params);
      const back = addVersionParams(P2, arq, { checksum: "b".repeat(64) });
      assert.equal((await one(P.arquitecto, ADD_VERSION, back.params)).r.version.version_number, 4);
    },
  );
});

describe("app.submit_document_version", () => {
  const SUBMIT = "select * from app.submit_document_version($1)";
  scenario("versión inexistente → CDE04", async () => {
    await fails(P.arquitecto, SUBMIT, [randomUUID()], "CDE04");
  });
  scenario("quien no puede cargar la categoría → 42501 (también sin sesión)", async () => {
    const v2 = addVersionParams(P2, DOCUMENTOS.p2Electrico, { submit: false });
    await run(P.arquitecto, ADD_VERSION, v2.params);
    await fails(P.propietario, SUBMIT, [v2.versionId], "42501");
    await fails(P.electrica, SUBMIT, [v2.versionId], "42501");
    await fails(null, SUBMIT, [v2.versionId], "42501");
  });
  scenario("versión no vigente o ya sometida → CDE01; borrador vigente → shared", async () => {
    const v2 = addVersionParams(P2, DOCUMENTOS.p2Electrico, { submit: false });
    await run(P.arquitecto, ADD_VERSION, v2.params);
    await fails(P.arquitecto, SUBMIT, [VERSIONES.p2Electrico], "CDE01");
    const submitted = await one(P.arquitecto, SUBMIT, [v2.versionId]);
    assert.equal(submitted.cde_state, "shared");
    await fails(P.arquitecto, SUBMIT, [v2.versionId], "CDE01");
  });
});

describe("app.submit_workflow_review", () => {
  const { p2Arquitectonico: arq, p2Electrico: elec, p2Hidrosanitario: hidro } = VERSIONES;

  scenario("sin sesión → 42501", async () => {
    await fails(null, REVIEW, review(P2, arq, "planos_tecnicos", "aprobado"), "42501");
  });
  scenario("decisión o etapa inválidas → CDE01", async () => {
    await fails(
      P.revision_tecnica,
      REVIEW,
      review(P2, arq, "planos_tecnicos", "pendiente"),
      "CDE01",
    );
    await fails(P.revision_tecnica, REVIEW, review(P2, arq, "planos_tecnicos", "vale"), "CDE01");
    await fails(P.revision_tecnica, REVIEW, review(P2, arq, "directorio", "aprobado"), "CDE01");
  });
  scenario("expediente inexistente o versión de otro expediente → CDE04", async () => {
    await fails(
      P.revision_tecnica,
      REVIEW,
      review(randomUUID(), arq, "planos_tecnicos", "aprobado"),
      "CDE04",
    );
    await fails(
      P.revision_tecnica,
      REVIEW,
      review(P2, VERSIONES.p1Arquitectonico, "planos_tecnicos", "aprobado"),
      "CDE04",
    );
  });
  scenario("versión no vigente → CDE01; versión ya publicada → CDE01", async () => {
    await fails(
      P.revision_tecnica,
      REVIEW,
      review(P2, VERSIONES.p2AnteproyectoV1, "anteproyecto", "aprobado"),
      "CDE01",
    );
    await fails(
      P.revision_tecnica,
      REVIEW,
      review(P2, VERSIONES.p2AnteproyectoV2, "anteproyecto", "aprobado"),
      "CDE01",
    );
  });
  scenario("etapa que no corresponde a la fase → CDE01", async () => {
    await fails(P.revision_tecnica, REVIEW, review(P2, arq, "anteproyecto", "aprobado"), "CDE01");
    await fails(P.revision_tecnica, REVIEW, review(P2, arq, "autorizacion", "aprobado"), "CDE01");
  });
  scenario("documento que no es plano técnico en la etapa de planos → CDE01", async () => {
    const cad = registerParams(P2, "cad");
    await run(P.arquitecto, REGISTER, cad.params);
    await fails(
      P.revision_tecnica,
      REVIEW,
      review(P2, cad.versionId, "planos_tecnicos", "aprobado"),
      "CDE01",
    );
  });
  scenario("rol o disciplina equivocados → 42501", async () => {
    for (const persona of [
      "arquitecto",
      "propietario",
      "contratista",
      "gobernanza",
      "mensura",
      "control_obras",
    ]) {
      await fails(P[persona], REVIEW, review(P2, arq, "planos_tecnicos", "aprobado"), "42501");
    }
    await fails(P.electrica, REVIEW, review(P2, hidro, "planos_tecnicos", "aprobado"), "42501");
    await fails(P.paisajismo, REVIEW, review(P2, elec, "planos_tecnicos", "aprobado"), "42501");
  });
  scenario("revisor suspendido o con membresía revocada → 42501", async () => {
    await suspend(P.electrica);
    await fails(P.electrica, REVIEW, review(P2, elec, "planos_tecnicos", "aprobado"), "42501");
    await revoke(P.hidrosanitaria, P2);
    await fails(
      P.hidrosanitaria,
      REVIEW,
      review(P2, hidro, "planos_tecnicos", "aprobado"),
      "42501",
    );
  });
  scenario(
    "el dictamen favorable de la disciplina no sella: lo sella Arquitectura (0083)",
    async () => {
      const stateOf = async () =>
        (
          await one(
            P.admin_general,
            "select cde_state from public.document_versions where id = $1",
            [elec],
          )
        ).cde_state;
      await prepareP2Slots();
      // Sin dictamen de Electricidad, Arquitectura no puede sellar.
      const early = await fails(
        P.revision_tecnica,
        REVIEW,
        review(P2, elec, "planos_tecnicos", "aprobado"),
        "CDE01",
      );
      assert.match(early.message, /Falta el dictamen favorable de Electricidad/);
      await works(P.electrica, REVIEW, review(P2, elec, "planos_tecnicos", "aprobado"));
      assert.equal(await stateOf(), "shared", "el dictamen no publica el plano");
      await works(P.revision_tecnica, REVIEW, review(P2, elec, "planos_tecnicos", "aprobado"));
      assert.equal(await stateOf(), "published");
      assert.equal(await phaseOf(P2), "planos_tecnicos");
      // Duplicado: la versión ya no está sometida.
      await fails(P.electrica, REVIEW, review(P2, elec, "planos_tecnicos", "aprobado"), "CDE01");
    },
  );
  scenario("devuelto: la versión vuelve a borrador con el motivo; la fase no cambia", async () => {
    await works(
      P.revision_tecnica,
      REVIEW,
      review(P2, arq, "planos_tecnicos", "devuelto", "Falta cota"),
    );
    const version = await one(
      P.admin_general,
      "select cde_state, rejection_reason, rejected_at is not null as rejected from public.document_versions where id = $1",
      [arq],
    );
    assert.deepEqual(version, { cde_state: "wip", rejection_reason: "Falta cota", rejected: true });
    assert.equal(await phaseOf(P2), "planos_tecnicos");
  });
  scenario("comentado: queda registrado y la versión sigue sometida", async () => {
    await works(P.electrica, REVIEW, review(P2, elec, "planos_tecnicos", "comentado", "Tablero"));
    const version = await one(
      P.admin_general,
      "select cde_state from public.document_versions where id = $1",
      [elec],
    );
    assert.equal(version.cde_state, "shared");
  });
  scenario(
    "Revisión Técnica aprueba planos → inicio de obra y entra el equipo de obra",
    async () => {
      const project = (await toInicioObra()).rows[0];
      assert.equal(project.phase, "inicio_obra");
      assert.equal(project.operational_status, "aprobado");
      const members = await run(
        P.admin_general,
        "select count(*)::int as n from public.project_members where project_id = $1 and user_id in ($2, $3) and status = 'active'",
        [P2, P.mensura, P.seguridad],
      );
      assert.equal(members.rows[0].n, 2);
    },
  );
});

// --- Obra ----------------------------------------------------------------------------------

describe("app.authorize_contractor", () => {
  const AUTHORIZE = "select * from app.authorize_contractor($1, $2)";
  scenario("expediente inexistente → CDE04", async () => {
    await fails(P.propietario, AUTHORIZE, [randomUUID(), EMAILS.contratista], "CDE04");
  });
  scenario("quien no es el propietario → 42501 (tampoco el administrador)", async () => {
    await toInicioObra();
    for (const persona of ["arquitecto", "control_obras", "gobernanza", "admin_general"]) {
      await fails(P[persona], AUTHORIZE, [P2, EMAILS.contratista], "42501");
    }
  });
  scenario("antes de aprobar los planos técnicos → CDE01", async () => {
    await fails(P.propietario, AUTHORIZE, [P2, EMAILS.contratista], "CDE01");
  });
  scenario("contratista inexistente, sin rol o suspendido → CDE01", async () => {
    await toInicioObra();
    await fails(P.propietario, AUTHORIZE, [P2, "nadie@costasur.com"], "CDE01");
    await fails(P.propietario, AUTHORIZE, [P2, EMAILS.arquitecto], "CDE01");
    await suspend(P.contratista);
    await fails(P.propietario, AUTHORIZE, [P2, EMAILS.contratista], "CDE01");
  });
  scenario("propietario suspendido → 42501 [0010]", async () => {
    await toInicioObra();
    await suspend(P.propietario);
    await fails(P.propietario, AUTHORIZE, [P2, EMAILS.contratista], "42501");
  });
  scenario(
    "feliz e idempotente: repetir no duplica; reautorizar reactiva una revocada",
    async () => {
      await toInicioObra();
      const first = await one(P.propietario, AUTHORIZE, [P2, EMAILS.contratista.toUpperCase()]);
      const again = await one(P.propietario, AUTHORIZE, [P2, EMAILS.contratista]);
      assert.equal(first.id, again.id);
      await revoke(P.contratista, P2);
      const back = await one(P.propietario, AUTHORIZE, [P2, EMAILS.contratista]);
      assert.equal(back.status, "active");
      const count = await one(
        P.admin_general,
        "select count(*)::int as n from public.project_members where project_id = $1 and membership_role = 'contratista'",
        [P2],
      );
      assert.equal(count.n, 1);
    },
  );
});

describe("app.create_contractor_request", () => {
  const CREATE = "select * from app.create_contractor_request($1, $2, current_date, $3)";
  scenario("quien no es contratista del expediente → 42501", async () => {
    for (const persona of ["propietario", "control_obras", "arquitecto", "admin_general"]) {
      await fails(P[persona], CREATE, [P1, "inspeccion_tecnica", "x"], "42501");
    }
    await fails(P.contratista, CREATE, [P2, "inspeccion_tecnica", "x"], "42501");
    await fails(P.contratista, CREATE, [randomUUID(), "inspeccion_tecnica", "x"], "42501");
  });
  scenario("contratista con membresía revocada → 42501", async () => {
    await revoke(P.contratista, P1);
    await fails(P.contratista, CREATE, [P1, "inspeccion_tecnica", "x"], "42501");
  });
  scenario("contratista suspendido → 42501 [0010]", async () => {
    await suspend(P.contratista);
    await fails(P.contratista, CREATE, [P1, "inspeccion_tecnica", "x"], "42501");
  });
  scenario(
    "inicio de obra con la obra ya activa → CDE01; inspección antes de obra activa → CDE01",
    async () => {
      await fails(P.contratista, CREATE, [P1, "inicio_obra", "x"], "CDE01");
      await toInicioObra();
      await run(P.propietario, "select app.authorize_contractor($1, $2)", [P2, EMAILS.contratista]);
      await fails(P.contratista, CREATE, [P2, "inspeccion_tecnica", "x"], "CDE01");
    },
  );
  scenario("tipo inválido → 23514", async () => {
    await fails(P.contratista, CREATE, [P1, "fiesta", "x"], "23514");
  });
  scenario("segunda solicitud de inicio en trámite → CDE01", async () => {
    await toInicioObra();
    await run(P.propietario, "select app.authorize_contractor($1, $2)", [P2, EMAILS.contratista]);
    await works(P.contratista, CREATE, [P2, "inicio_obra", "Inicio"]);
    await fails(P.contratista, CREATE, [P2, "inicio_obra", "Otra vez"], "CDE01");
  });
  scenario("feliz: queda sometida y el evento no es visible al propietario", async () => {
    const request = await one(P.contratista, CREATE, [P1, "vaciado_hormigon", "  Losa 2  "]);
    assert.equal(request.status, "submitted");
    assert.equal(request.description, "Losa 2");
    const event = await one(
      P.admin_general,
      "select visible_to_owner from public.workflow_events where entity_id = $1",
      [request.id],
    );
    assert.equal(event.visible_to_owner, false);
  });
});

describe("app.resolve_contractor_request", () => {
  const RESOLVE = "select * from app.resolve_contractor_request($1, $2, $3)";
  scenario("estado inválido → CDE01; solicitud inexistente → CDE04", async () => {
    for (const status of ["submitted", "draft", "vale"]) {
      await fails(P.control_obras, RESOLVE, [seedRequest, status, null], "CDE01");
    }
    await fails(P.control_obras, RESOLVE, [randomUUID(), "approved", null], "CDE04");
  });
  scenario("quien no es Control de Obras del expediente → 42501", async () => {
    for (const persona of ["contratista", "propietario", "revision_tecnica", "gobernanza"]) {
      await fails(P[persona], RESOLVE, [seedRequest, "approved", null], "42501");
    }
    await revoke(P.control_obras, P1);
    await fails(P.control_obras, RESOLVE, [seedRequest, "approved", null], "42501");
  });
  scenario("Control suspendido → 42501", async () => {
    await suspend(P.control_obras);
    await fails(P.control_obras, RESOLVE, [seedRequest, "scheduled", null], "42501");
  });
  scenario("programar una inspección la crea; el comentario se anexa", async () => {
    const request = await one(P.control_obras, RESOLVE, [seedRequest, "scheduled", "Lunes 8:00"]);
    assert.match(request.description, /Lunes 8:00$/);
    const inspection = await one(
      P.control_obras,
      "select inspection_type, status from public.inspections where request_id = $1",
      [seedRequest],
    );
    assert.deepEqual(inspection, { inspection_type: "topografica", status: "scheduled" });
  });
  scenario("aprobar el inicio de obra activa la obra", async () => {
    await toInicioObra();
    await run(P.propietario, "select app.authorize_contractor($1, $2)", [P2, EMAILS.contratista]);
    const request = await one(
      P.contratista,
      "select * from app.create_contractor_request($1, 'inicio_obra', current_date, 'Inicio')",
      [P2],
    );
    // R3.1: sin el Registro de Obra completo no se aprueba el inicio.
    await fails(P.control_obras, RESOLVE, [request.id, "approved", "Autorizado"], "CDE01");
    await completeRegistrationSql(
      run,
      { owner: P.propietario, contractor: P.contratista, control: P.control_obras },
      P2,
    );
    await works(P.control_obras, RESOLVE, [request.id, "approved", "Autorizado"]);
    assert.equal(await phaseOf(P2), "obra_activa");
  });
});

describe("app.set_project_status", () => {
  const STATUS = "select * from app.set_project_status($1, $2, $3)";
  scenario("estado inválido → CDE01", async () => {
    for (const status of ["archivada", "en_revision", "x"]) {
      await fails(P.control_obras, STATUS, [P1, status, null], "CDE01");
    }
  });
  scenario("quien no es Control de Obras del expediente → 42501", async () => {
    for (const persona of ["contratista", "propietario", "arquitecto", "gobernanza"]) {
      await fails(P[persona], STATUS, [P1, "paralizada", null], "42501");
    }
    await fails(P.control_obras, STATUS, [randomUUID(), "paralizada", null], "42501");
  });
  scenario("expediente inexistente (administrador) → CDE04; fuera de obra → CDE01", async () => {
    await fails(P.admin_general, STATUS, [randomUUID(), "paralizada", null], "CDE04");
    await fails(P.control_obras, STATUS, [P2, "paralizada", null], "CDE01");
  });
  scenario(
    "paralizar, finalizar (cierre, 100 %) y reabrir; el propietario ve el evento",
    async () => {
      assert.equal(
        (await one(P.control_obras, STATUS, [P1, "paralizada", "Lluvias"])).phase,
        "obra_activa",
      );
      const closed = await one(P.control_obras, STATUS, [P1, "finalizada", null]);
      assert.equal(closed.phase, "cierre");
      assert.equal(Number(closed.progress_percent), 100);
      assert.equal(
        (await one(P.control_obras, STATUS, [P1, "obra_activa", null])).phase,
        "obra_activa",
      );
      const seen = await one(
        P.propietario,
        "select count(*)::int as n from public.workflow_events where project_id = $1 and event_type = 'status_changed'",
        [P1],
      );
      assert.equal(seen.n, 3);
    },
  );
});
