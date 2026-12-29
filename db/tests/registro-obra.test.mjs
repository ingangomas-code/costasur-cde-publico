// R3.1 · Registro de Obra digital (01.05) con doble aceptación (migración 0064).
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

const STATUS = "select app.works_registration_status($1) as s";
const SAVE = "select * from app.save_works_registration($1, $2, $3, $4, $5, $6, $7)";
// R4.3: un mantenimiento describe los trabajos en el registro.
const DESC = "Pintura general e impermeabilización del techo.";
const ACCEPT = "select * from app.accept_works_registration($1)";
const CHECK = "select * from app.record_registration_check($1, $2, $3, $4)";
const ISSUE = "select * from app.issue_works_license($1)";
const status = async (id, user = P.control) => (await tx.one(user, STATUS, [id])).s;
const phaseOf = async (id) =>
  (await tx.one(P.admin, "select phase from public.projects where id = $1", [id])).phase;

/** Un mantenimiento autorizado entra directo a inicio de obra (vía «registro»). */
async function inStartPhase(title) {
  const lot = { id: await freeOwnerLot(tx) };
  const project = await tx.one(
    P.owner,
    "select * from app.create_project($1, null, $2, 'mantenimiento', 'architect.demo@costasur.com')",
    [lot.id, title],
  );
  const { versionId } = await registerDoc(tx, P.architect, project.id, "autorizacion", "Carta");
  await tx.as(
    P.review,
    "select * from app.submit_workflow_review($1, $2, 'autorizacion', 'aprobado', 'ok')",
    [project.id, versionId],
  );
  assert.equal(await phaseOf(project.id), "inicio_obra");
  return project.id;
}

// Datos del 01.05 ficticio de Los Limones F-27 (fixtures/costasur/ejemplos). La fecha de
// conclusión del ejemplo (30/09/2027) se sustituye por una relativa para que la prueba no caduque.
const F27 = ["remodelacion_anexos", "1-00-00000-1", "Ing. Tomás Rivas Almonte"];

describe("Registro de Obra 01.05", () => {
  let project;

  it("sin contratista autorizado, todo está por hacer", async () => {
    project = await inStartPhase("Registro de Obra F-27");
    const s = await status(project, P.owner);
    assert.equal(s.registration, null);
    assert.equal(s.default_work_type, "mantenimiento");
    assert.equal(s.fee_reference_rd, 1000);
    assert.equal(s.validity_months, 3, "licencia corta de mantenimiento (R4.3)");
    assert.equal(s.minor_works, true);
    assert.match(s.missing.join(" | "), /no ha autorizado al contratista/);
    assert.match(s.missing.join(" | "), /Aceptación del propietario/);
  });

  it("quién llena y quién acepta", async () => {
    await tx.as(
      P.owner,
      "select * from app.authorize_contractor($1, 'contractor.demo@costasur.com')",
      [project],
    );
    const end = (await tx.one(P.admin, "select (current_date + 300) as d")).d;
    await tx.expectError(
      P.architect,
      SAVE,
      [project, F27[0], end, F27[1], F27[2], "PC-1", DESC],
      "42501",
    );
    await tx.expectError(P.contractor, ACCEPT, [project], "CDE01"); // aún sin datos
    await tx.expectError(
      P.contractor,
      SAVE,
      [project, F27[0], "2020-01-01", F27[1], F27[2], "PC-1", DESC],
      "CDE01",
    );
    await tx.expectError(
      P.contractor,
      SAVE,
      [project, "obra_menor", end, F27[1], F27[2], "PC-1", DESC],
      "22023",
    );
    const saved = await tx.one(P.contractor, SAVE, [
      project,
      F27[0],
      end,
      F27[1],
      F27[2],
      "PC-2026-0042",
      DESC,
    ]);
    assert.equal(saved.work_type, "remodelacion_anexos");
    assert.equal(saved.contractor_representative, "Ing. Tomás Rivas Almonte");
    await tx.expectError(P.control, ACCEPT, [project], "42501");
    await tx.expectError(P.architect, ACCEPT, [project], "42501");
  });

  it("si los datos cambian después de aceptar, las dos aceptaciones se anulan", async () => {
    await tx.as(P.owner, ACCEPT, [project]);
    await tx.as(P.contractor, ACCEPT, [project]);
    let s = await status(project);
    assert.ok(s.registration.owner_accepted_at && s.registration.contractor_accepted_at);
    const end = (await tx.one(P.admin, "select (current_date + 320) as d")).d;
    await tx.as(P.contractor, SAVE, [project, F27[0], end, F27[1], F27[2], "PC-2026-0042", DESC]);
    s = await status(project);
    assert.equal(s.registration.owner_accepted_at, null);
    assert.equal(s.registration.contractor_accepted_at, null);
    // Guardar lo mismo no anula nada.
    await tx.as(P.owner, ACCEPT, [project]);
    await tx.as(P.contractor, SAVE, [project, F27[0], end, F27[1], F27[2], "PC-2026-0042", DESC]);
    assert.ok((await status(project)).registration.owner_accepted_at);
  });

  it("sin las dos aceptaciones no se emite la licencia", async () => {
    await registerDoc(tx, P.contractor, project, "cronograma", "Cronograma");
    await registerDoc(tx, P.owner, project, "comprobante_tasa", "Comprobante tasa RD$1 000");
    await tx.as(P.control, CHECK, [project, "no_objecion", null, "Sin deudas con Costasur"]);
    // Mantenimiento (R4.3): Control valida el alcance; la reunión en sitio no se exige.
    assert.ok(
      (await status(project)).missing.includes(
        "Alcance de mantenimiento validado (Control de Obras)",
      ),
    );
    await tx.as(P.control, CHECK, [project, "alcance", null, null]);
    const s = await status(project);
    assert.deepEqual(s.missing, ["Aceptación del contratista"]);
    await tx.expectError(P.control, ISSUE, [project], "CDE01");
    assert.equal(await phaseOf(project), "inicio_obra");
  });

  it("las comprobaciones son de Control de Obras; la inducción solo si el contratista es nuevo", async () => {
    await tx.expectError(P.owner, CHECK, [project, "no_objecion", null, null], "42501");
    await tx.expectError(
      P.contractor,
      CHECK,
      [project, "reunion_sitio", "2026-01-15", null],
      "42501",
    );
    await tx.expectError(P.control, CHECK, [project, "reunion_sitio", null, null], "CDE01");
    await tx.expectError(P.control, CHECK, [project, "otra", null, null], "22023");
    // contractor.demo ya tiene obra iniciada (CDE-DEMO-001): no es nuevo.
    assert.equal((await status(project)).induction_required, false);
    await tx.expectError(P.control, CHECK, [project, "induccion", "2026-01-15", null], "CDE01");
  });

  it("la licencia de inicio de obra no se crea a mano", async () => {
    await tx.expectError(
      P.control,
      "select * from app.create_license($1, 'inicio_obra', 'X-INICIO', 'issued', null, null)",
      [DEMO_PROJECT],
      "CDE01",
    );
  });

  it("con todo completo, Control emite la licencia corta (3 meses) y la obra se activa", async () => {
    await tx.as(P.contractor, ACCEPT, [project]);
    const request = await tx.one(
      P.contractor,
      "select * from app.create_contractor_request($1, 'inicio_obra', current_date, 'Inicio')",
      [project],
    );
    await tx.expectError(P.contractor, ISSUE, [project], "42501");
    const license = await tx.one(P.control, ISSUE, [project]);
    assert.equal(license.license_type, "inicio_obra");
    assert.equal(license.status, "issued");
    const expiry = await tx.one(
      P.admin,
      "select expires_at = (current_date + interval '3 months')::date as ok from public.licenses where id = $1",
      [license.id],
    );
    assert.equal(expiry.ok, true, "vence a los 3 meses");
    assert.equal(await phaseOf(project), "obra_activa");
    const req = await tx.one(
      P.admin,
      "select status from public.contractor_requests where id = $1",
      [request.id],
    );
    assert.equal(req.status, "approved", "la solicitud de inicio queda aprobada con la licencia");
    assert.equal((await status(project)).registration.license_id, license.id);
    await tx.expectError(P.control, ISSUE, [project], "CDE01"); // ya no está en inicio de obra
  });
});

describe("la aprobación del inicio pasa por el Registro de Obra", () => {
  it("Control no aprueba el inicio con el registro incompleto; completo, sí", async () => {
    const project = await inStartPhase("Inicio sin registro");
    await tx.as(
      P.owner,
      "select * from app.authorize_contractor($1, 'contractor.demo@costasur.com')",
      [project],
    );
    const request = await tx.one(
      P.contractor,
      "select * from app.create_contractor_request($1, 'inicio_obra', current_date, 'Inicio')",
      [project],
    );
    const RESOLVE = "select * from app.resolve_contractor_request($1, 'approved', 'ok')";
    await tx.expectError(P.control, RESOLVE, [request.id], "CDE01");
    await completeRegistration(tx, project);
    await tx.as(P.control, RESOLVE, [request.id]);
    assert.equal(await phaseOf(project), "obra_activa");
    const licenses = await tx.one(
      P.admin,
      "select count(*)::int as n from public.licenses where project_id = $1 and license_type = 'inicio_obra'",
      [project],
    );
    assert.equal(licenses.n, 1);
  });
});
