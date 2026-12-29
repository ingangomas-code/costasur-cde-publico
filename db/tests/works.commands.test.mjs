// Pruebas de 0021_works_commands.sql: bitacora, incidencias, inspecciones y licencias.
// Requiere: npm run db:up && npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  DEMO_PROJECT,
  MISSING,
  P,
  newOwnerProject,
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

const LOGBOOK = "select * from app.add_logbook_entry($1, $2, $3, $4, $5, $6)";
const REPORT = "select * from app.report_incident($1, $2, $3, $4)";
const UPDATE_INCIDENT = "select * from app.update_incident($1, $2, $3, $4, $5)";
const SCHEDULE = "select * from app.schedule_inspection($1, $2, $3, $4, $5)";
const UPDATE_INSPECTION = "select * from app.update_inspection($1, $2, $3, $4, $5, $6)";
const CREATE_LICENSE = "select * from app.create_license($1, $2, $3, $4, $5, $6)";
const UPDATE_LICENSE = "select * from app.update_license($1, $2, $3, $4)";

describe("app.add_logbook_entry", () => {
  it("el contratista anota la bitácora y el avance físico del expediente sube", async () => {
    const entry = await tx.one(P.contractor, LOGBOOK, [
      DEMO_PROJECT,
      null,
      45,
      "Losa de segundo nivel",
      "Vaciado completado.",
      "Soleado",
    ]);
    assert.equal(entry.author_id, P.contractor);
    const project = await tx.one(
      P.admin,
      "select progress_percent from public.projects where id = $1",
      [DEMO_PROJECT],
    );
    assert.equal(Number(project.progress_percent), 45);
    const event = await tx.one(
      P.control,
      "select count(*)::int n from public.workflow_events where entity_id = $1 and event_type = 'logbook_entry_added'",
      [entry.id],
    );
    assert.equal(event.n, 1);
  });

  it("Control de Obras también puede anotar", async () => {
    const entry = await tx.one(P.control, LOGBOOK, [
      DEMO_PROJECT,
      null,
      null,
      "Visita",
      "Sin novedad.",
      null,
    ]);
    assert.equal(entry.author_id, P.control);
  });

  it("propietario, arquitecto y Legal no escriben en la bitácora (42501)", async () => {
    for (const user of [P.owner, P.architect, P.legal]) {
      await tx.expectError(user, LOGBOOK, [DEMO_PROJECT, null, null, "X", "Y", null], "42501");
    }
  });

  it("reglas: expediente inexistente, fecha futura, campos vacíos y fase incorrecta", async () => {
    await tx.expectError(P.control, LOGBOOK, [MISSING, null, null, "X", "Y", null], "CDE04");
    const tomorrow = (await tx.one(P.control, "select (current_date + 1)::text d")).d;
    await tx.expectError(
      P.control,
      LOGBOOK,
      [DEMO_PROJECT, tomorrow, null, "X", "Y", null],
      "CDE01",
    );
    await tx.expectError(P.control, LOGBOOK, [DEMO_PROJECT, null, null, " ", "Y", null], "CDE01");
    const fresh = await newOwnerProject(tx);
    await tx.expectError(P.control, LOGBOOK, [fresh.id, null, null, "X", "Y", null], "CDE01");
  });
});

describe("incidencias", () => {
  let incidentId;

  it("un miembro interno reporta; el propietario no puede", async () => {
    const incident = await tx.one(P.architect, REPORT, [
      DEMO_PROJECT,
      "high",
      "Fisura en muro",
      "Fisura diagonal en el muro norte.",
    ]);
    assert.equal(incident.status, "open");
    assert.equal(incident.reporter_id, P.architect);
    incidentId = incident.id;
    await tx.expectError(P.owner, REPORT, [DEMO_PROJECT, "low", "X", "Y"], "42501");
    await tx.expectError(P.architect, REPORT, [MISSING, "low", "X", "Y"], "CDE04");
    await tx.expectError(P.architect, REPORT, [DEMO_PROJECT, "low", "", "Y"], "CDE01");
  });

  it("solo Control de Obras gestiona la incidencia", async () => {
    await tx.expectError(
      P.contractor,
      UPDATE_INCIDENT,
      [incidentId, "in_progress", null, null, null],
      "42501",
    );
    await tx.expectError(
      P.control,
      UPDATE_INCIDENT,
      [MISSING, "in_progress", null, null, null],
      "CDE04",
    );
  });

  it("asignar exige miembro activo; resolver exige resolución; cerrar exige estar resuelta", async () => {
    await tx.expectError(
      P.control,
      UPDATE_INCIDENT,
      [incidentId, null, null, P.gobernanza, null],
      "CDE01",
    );
    const assigned = await tx.one(P.control, UPDATE_INCIDENT, [
      incidentId,
      "in_progress",
      "critical",
      P.contractor,
      null,
    ]);
    assert.equal(assigned.assigned_to, P.contractor);
    assert.equal(assigned.severity, "critical");
    await tx.expectError(
      P.control,
      UPDATE_INCIDENT,
      [incidentId, "closed", null, null, "ok"],
      "CDE01",
    );
    await tx.expectError(
      P.control,
      UPDATE_INCIDENT,
      [incidentId, "resolved", null, null, null],
      "CDE01",
    );
    const resolved = await tx.one(P.control, UPDATE_INCIDENT, [
      incidentId,
      "resolved",
      null,
      null,
      "Muro reforzado con malla.",
    ]);
    assert.equal(resolved.status, "resolved");
    assert.ok(resolved.resolved_at);
    const closed = await tx.one(P.control, UPDATE_INCIDENT, [
      incidentId,
      "closed",
      null,
      null,
      null,
    ]);
    assert.equal(closed.status, "closed");
    assert.equal(closed.resolution, "Muro reforzado con malla.");
    await tx.expectError(
      P.control,
      UPDATE_INCIDENT,
      [incidentId, "open", null, null, null],
      "CDE01",
    );
  });
});

describe("inspecciones", () => {
  let inspectionId;
  let requestId;

  it("Control de Obras programa; otros roles no", async () => {
    requestId = (
      await tx.one(
        P.control,
        "select id from public.contractor_requests where project_id = $1 and request_type = 'inspeccion_topografica'",
        [DEMO_PROJECT],
      )
    ).id;
    const inspection = await tx.one(P.control, SCHEDULE, [
      DEMO_PROJECT,
      "topografica",
      "2026-12-01T14:00:00Z",
      P.control,
      requestId,
    ]);
    assert.equal(inspection.status, "scheduled");
    inspectionId = inspection.id;
    await tx.expectError(
      P.contractor,
      SCHEDULE,
      [DEMO_PROJECT, "tecnica", null, null, null],
      "42501",
    );
    await tx.expectError(P.owner, SCHEDULE, [DEMO_PROJECT, "tecnica", null, null, null], "42501");
    await tx.expectError(P.control, SCHEDULE, [MISSING, "tecnica", null, null, null], "CDE04");
  });

  it("reglas al programar: fase, inspector y solicitud del mismo expediente", async () => {
    const fresh = await newOwnerProject(tx);
    await tx.expectError(P.control, SCHEDULE, [fresh.id, "tecnica", null, null, null], "CDE01");
    await tx.expectError(
      P.control,
      SCHEDULE,
      [DEMO_PROJECT, "tecnica", null, P.gobernanza, null],
      "CDE01",
    );
    await tx.expectError(
      P.control,
      SCHEDULE,
      [DEMO_PROJECT, "tecnica", null, null, MISSING],
      "CDE01",
    );
  });

  it("una inspección solicitada pasa a programada al fijar fecha", async () => {
    const requested = await tx.one(P.control, SCHEDULE, [
      DEMO_PROJECT,
      "seguridad",
      null,
      null,
      null,
    ]);
    assert.equal(requested.status, "requested");
    const scheduled = await tx.one(P.control, UPDATE_INSPECTION, [
      requested.id,
      null,
      "2026-12-02T10:00:00Z",
      null,
      null,
      null,
    ]);
    assert.equal(scheduled.status, "scheduled");
    await tx.expectError(
      P.control,
      UPDATE_INSPECTION,
      [requested.id, "requested", null, null, null, null],
      "CDE01",
    );
  });

  it("completar exige hallazgos y completa la solicitud ligada", async () => {
    await tx.expectError(
      P.contractor,
      UPDATE_INSPECTION,
      [inspectionId, "completed", null, null, "x", null],
      "42501",
    );
    await tx.expectError(
      P.control,
      UPDATE_INSPECTION,
      [inspectionId, "completed", null, null, null, null],
      "CDE01",
    );
    await tx.expectError(
      P.control,
      UPDATE_INSPECTION,
      [inspectionId, null, null, null, null, MISSING],
      "CDE01",
    );
    const done = await tx.one(P.control, UPDATE_INSPECTION, [
      inspectionId,
      "completed",
      null,
      null,
      "Niveles conformes al plano.",
      null,
    ]);
    assert.equal(done.status, "completed");
    assert.ok(done.completed_at);
    const request = await tx.one(
      P.control,
      "select status from public.contractor_requests where id = $1",
      [requestId],
    );
    assert.equal(request.status, "completed");
    await tx.expectError(
      P.control,
      UPDATE_INSPECTION,
      [inspectionId, "cancelled", null, null, null, null],
      "CDE01",
    );
    await tx.expectError(
      P.control,
      UPDATE_INSPECTION,
      [MISSING, "cancelled", null, null, null, null],
      "CDE04",
    );
  });
});

describe("licencias", () => {
  let licenseId;

  it("Control de Obras emite; el propietario la ve pero no la emite", async () => {
    const license = await tx.one(P.control, CREATE_LICENSE, [
      DEMO_PROJECT,
      "construccion",
      "COSTASUR-LIC-T001",
      "issued",
      null,
      null,
    ]);
    assert.equal(license.issued_by, P.control);
    assert.ok(license.issued_at);
    licenseId = license.id;
    const seen = await tx.one(
      P.owner,
      "select count(*)::int n from public.licenses where id = $1",
      [licenseId],
    );
    assert.equal(seen.n, 1);
    await tx.expectError(
      P.owner,
      CREATE_LICENSE,
      [DEMO_PROJECT, "otra", "X-1", null, null, null],
      "42501",
    );
    await tx.expectError(
      P.control,
      CREATE_LICENSE,
      [MISSING, "otra", "X-1", null, null, null],
      "CDE04",
    );
  });

  it("reglas al emitir: número único, estado inicial, fase y documento del expediente", async () => {
    await tx.expectError(
      P.control,
      CREATE_LICENSE,
      [DEMO_PROJECT, "otra", "costasur-lic-0001", null, null, null],
      "CDE01",
    );
    await tx.expectError(
      P.control,
      CREATE_LICENSE,
      [DEMO_PROJECT, "otra", "X-2", "revoked", null, null],
      "CDE01",
    );
    await tx.expectError(
      P.control,
      CREATE_LICENSE,
      [DEMO_PROJECT, "otra", "X-3", null, null, MISSING],
      "CDE01",
    );
    const fresh = await newOwnerProject(tx);
    await tx.expectError(
      P.control,
      CREATE_LICENSE,
      [fresh.id, "otra", "X-4", null, null, null],
      "CDE01",
    );
  });

  it("ciclo de vida: emitida -> suspendida -> emitida -> revocada (terminal)", async () => {
    await tx.expectError(
      P.contractor,
      UPDATE_LICENSE,
      [licenseId, "suspended", null, null],
      "42501",
    );
    assert.equal(
      (await tx.one(P.control, UPDATE_LICENSE, [licenseId, "suspended", null, null])).status,
      "suspended",
    );
    assert.equal(
      (await tx.one(P.control, UPDATE_LICENSE, [licenseId, "issued", null, null])).status,
      "issued",
    );
    assert.equal(
      (await tx.one(P.control, UPDATE_LICENSE, [licenseId, "revoked", null, null])).status,
      "revoked",
    );
    await tx.expectError(P.control, UPDATE_LICENSE, [licenseId, "issued", null, null], "CDE01");
    await tx.expectError(P.control, UPDATE_LICENSE, [MISSING, "issued", null, null], "CDE04");
  });

  it("un borrador no puede vencer sin emitirse; al emitirlo registra quién", async () => {
    const draft = await tx.one(P.control, CREATE_LICENSE, [
      DEMO_PROJECT,
      "ocupacion",
      "X-5",
      "draft",
      null,
      null,
    ]);
    assert.equal(draft.issued_by, null);
    await tx.expectError(P.control, UPDATE_LICENSE, [draft.id, "expired", null, null], "CDE01");
    const issued = await tx.one(P.control, UPDATE_LICENSE, [draft.id, "issued", null, null]);
    assert.equal(issued.issued_by, P.control);
  });
});

describe("las nuevas funciones no abren escrituras directas", () => {
  it("cde_app sigue sin poder borrar en tablas de obra", async () => {
    await tx.expectError(P.admin, "delete from public.incidents", [], "42501");
    await tx.expectError(P.admin, "delete from public.licenses", [], "42501");
  });

  it("un documento del expediente puede adjuntarse como informe de inspección", async () => {
    const doc = await registerDoc(tx, P.control, DEMO_PROJECT, "inspeccion", "Informe");
    const inspection = await tx.one(P.control, SCHEDULE, [
      DEMO_PROJECT,
      "tecnica",
      "2026-12-03T10:00:00Z",
      null,
      null,
    ]);
    const updated = await tx.one(P.control, UPDATE_INSPECTION, [
      inspection.id,
      "completed",
      null,
      null,
      "Conforme.",
      doc.documentId,
    ]);
    assert.equal(updated.report_document_id, doc.documentId);
  });
});
