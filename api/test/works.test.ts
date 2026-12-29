// Endpoints de obra sobre el expediente demo en obra activa: solicitudes del contratista,
// bandeja de Control, bitácora, incidencias, inspecciones y licencias.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  DEMO_PROJECT,
  MISSING,
  P,
  openHarness,
  registerDoc,
  type Harness,
} from "./projects.harness.js";

let h: Harness;

before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

const base = `/api/projects/${DEMO_PROJECT}`;

describe("solicitudes del contratista", () => {
  let requestId: string;

  it("POST: el contratista solicita (201); otros roles 403; reglas 409; 400; 404; 401", async () => {
    const created = await h.call(P.contractor, "POST", `${base}/requests`, {
      requestType: "vaciado_hormigon",
      requestedDate: "2026-12-10",
      description: "Losa del segundo nivel.",
    });
    assert.equal(created.statusCode, 201);
    requestId = (created.body.request as { id: string }).id;

    assert.equal(
      (await h.call(P.control, "POST", `${base}/requests`, { requestType: "otro" })).statusCode,
      403,
    );
    const start = await h.call(P.contractor, "POST", `${base}/requests`, {
      requestType: "inicio_obra",
    });
    assert.equal(start.statusCode, 409, "la obra ya está activa");
    const badDate = await h.call(P.contractor, "POST", `${base}/requests`, {
      requestType: "otro",
      requestedDate: "10/12/2026",
    });
    assert.equal(badDate.statusCode, 400);
    const missing = await h.call(P.contractor, "POST", `/api/projects/${MISSING}/requests`, {
      requestType: "otro",
    });
    assert.equal(missing.statusCode, 404);
    assert.equal(
      (await h.call(null, "POST", `${base}/requests`, { requestType: "otro" })).statusCode,
      401,
    );
  });

  it("GET por expediente: interno con filtro de estado; el propietario 403", async () => {
    const res = await h.call(P.contractor, "GET", `${base}/requests?status=submitted`);
    assert.equal(res.statusCode, 200);
    const requests = res.body.requests as { id: string; requested_by_name: string }[];
    assert.ok(requests.some((r) => r.id === requestId));
    assert.ok(requests.every((r) => r.requested_by_name === "Contratista Demo"));
    assert.equal((await h.call(P.owner, "GET", `${base}/requests`)).statusCode, 403);
    assert.equal((await h.call(P.contractor, "GET", `${base}/requests?status=x`)).statusCode, 400);
  });

  it("GET /api/requests: bandeja de Control de Obras; el contratista 403", async () => {
    const res = await h.call(P.control, "GET", "/api/requests?status=submitted");
    assert.equal(res.statusCode, 200);
    const inbox = res.body.requests as { project_code: string; status: string }[];
    assert.ok(inbox.every((r) => r.status === "submitted"));
    // Con el CDE poblado hay más solicitudes; las del expediente demo son dos.
    assert.equal(inbox.filter((r) => r.project_code === "CDE-DEMO-001").length, 2);
    const page = await h.call(P.control, "GET", "/api/requests?limit=1");
    assert.equal((page.body.requests as unknown[]).length, 1);
    assert.ok(page.body.nextCursor);
    assert.equal((await h.call(P.contractor, "GET", "/api/requests")).statusCode, 403);
    assert.equal((await h.call(P.owner, "GET", "/api/requests")).statusCode, 403);
    assert.equal((await h.call(null, "GET", "/api/requests")).statusCode, 401);
  });

  it("POST /resolve: Control programa; 403/404/400", async () => {
    const url = `/api/requests/${requestId}/resolve`;
    const res = await h.call(P.control, "POST", url, {
      status: "scheduled",
      comment: "Jueves 8:00",
    });
    assert.equal(res.statusCode, 200);
    assert.equal((res.body.request as { status: string }).status, "scheduled");
    assert.equal((await h.call(P.architect, "POST", url, { status: "approved" })).statusCode, 403);
    const missing = await h.call(P.control, "POST", `/api/requests/${MISSING}/resolve`, {
      status: "approved",
    });
    assert.equal(missing.statusCode, 404);
    assert.equal((await h.call(P.control, "POST", url, { status: "submitted" })).statusCode, 400);
  });
});

describe("bitácora", () => {
  it("GET: interna y ordenada por fecha; el propietario 403; 404", async () => {
    const res = await h.call(P.architect, "GET", `${base}/logbook`);
    assert.equal(res.statusCode, 200);
    const entries = res.body.entries as { entry_date: string; author_name: string }[];
    assert.deepEqual(
      entries.map((e) => e.entry_date),
      ["2026-09-18", "2026-07-20"],
    );
    assert.equal(entries[0]?.author_name, "Contratista Demo");
    const page = await h.call(P.architect, "GET", `${base}/logbook?limit=1`);
    const next = await h.call(
      P.architect,
      "GET",
      `${base}/logbook?limit=1&cursor=${page.body.nextCursor as string}`,
    );
    assert.equal((next.body.entries as { entry_date: string }[])[0]?.entry_date, "2026-07-20");
    assert.equal((await h.call(P.owner, "GET", `${base}/logbook`)).statusCode, 403);
    assert.equal(
      (await h.call(P.control, "GET", `/api/projects/${MISSING}/logbook`)).statusCode,
      404,
    );
  });

  it("POST: contratista 201; arquitecto 403; fecha futura 409; avance > 100 400", async () => {
    const ok = await h.call(P.contractor, "POST", `${base}/logbook`, {
      entryDate: "2026-10-01",
      progressPercent: 41,
      title: "Muros de segundo nivel",
      description: "Levantamiento de muros.",
    });
    assert.equal(ok.statusCode, 201);
    assert.equal((ok.body.entry as { entry_date: string }).entry_date, "2026-10-01");
    const architect = await h.call(P.architect, "POST", `${base}/logbook`, {
      title: "X",
      description: "Y",
    });
    assert.equal(architect.statusCode, 403);
    const future = await h.call(P.contractor, "POST", `${base}/logbook`, {
      entryDate: "2999-01-01",
      title: "X",
      description: "Y",
    });
    assert.equal(future.statusCode, 409);
    const tooMuch = await h.call(P.contractor, "POST", `${base}/logbook`, {
      progressPercent: 120,
      title: "X",
      description: "Y",
    });
    assert.equal(tooMuch.statusCode, 400);
  });
});

describe("incidencias", () => {
  let incidentId: string;

  it("POST: miembro interno 201; propietario 403; 400; 404", async () => {
    const created = await h.call(P.electrica, "POST", `${base}/incidents`, {
      title: "Tablero sin tierra",
      description: "El tablero provisional no tiene puesta a tierra.",
    });
    assert.equal(created.statusCode, 201);
    const incident = created.body.incident as { id: string; severity: string; status: string };
    assert.equal(incident.severity, "medium");
    assert.equal(incident.status, "open");
    incidentId = incident.id;
    const owner = await h.call(P.owner, "POST", `${base}/incidents`, {
      title: "X",
      description: "Y",
    });
    assert.equal(owner.statusCode, 403);
    const invalid = await h.call(P.electrica, "POST", `${base}/incidents`, {
      title: "X",
      description: "Y",
      severity: "apocaliptica",
    });
    assert.equal(invalid.statusCode, 400);
    const missing = await h.call(P.electrica, "POST", `/api/projects/${MISSING}/incidents`, {
      title: "X",
      description: "Y",
    });
    assert.equal(missing.statusCode, 404);
  });

  it("GET: filtros y nombres; el propietario 403", async () => {
    const res = await h.call(P.control, "GET", `${base}/incidents?status=open`);
    assert.equal(res.statusCode, 200);
    const incidents = res.body.incidents as { id: string; reporter_name: string }[];
    assert.deepEqual(
      incidents.map((i) => i.reporter_name),
      ["Electricidad Demo"],
    );
    const high = await h.call(P.control, "GET", `${base}/incidents?severity=high`);
    assert.equal((high.body.incidents as unknown[]).length, 1);
    assert.equal((await h.call(P.owner, "GET", `${base}/incidents`)).statusCode, 403);
  });

  it("PATCH: Control asigna y resuelve; 409 sin resolución; 403; 404; 400 vacío", async () => {
    const url = `/api/incidents/${incidentId}`;
    const assigned = await h.call(P.control, "PATCH", url, {
      status: "in_progress",
      assignedTo: P.electrica,
    });
    assert.equal(assigned.statusCode, 200);
    assert.equal((assigned.body.incident as { assigned_to: string }).assigned_to, P.electrica);
    assert.equal((await h.call(P.control, "PATCH", url, { status: "resolved" })).statusCode, 409);
    assert.equal((await h.call(P.control, "PATCH", url, { status: "closed" })).statusCode, 409);
    assert.equal((await h.call(P.electrica, "PATCH", url, { status: "resolved" })).statusCode, 403);
    assert.equal(
      (await h.call(P.control, "PATCH", `/api/incidents/${MISSING}`, { status: "open" }))
        .statusCode,
      404,
    );
    assert.equal((await h.call(P.control, "PATCH", url, {})).statusCode, 400);
    const resolved = await h.call(P.control, "PATCH", url, {
      status: "resolved",
      resolution: "Se instaló la puesta a tierra.",
    });
    assert.ok((resolved.body.incident as { resolved_at: string | null }).resolved_at);
  });
});

describe("inspecciones", () => {
  let inspectionId: string;

  it("POST: Control programa (201); contratista 403; 409 inspector ajeno; 400; 404", async () => {
    const created = await h.call(P.control, "POST", `${base}/inspections`, {
      inspectionType: "electrica",
      scheduledAt: "2026-12-05T13:00:00Z",
      inspectorId: P.electrica,
    });
    assert.equal(created.statusCode, 201);
    const inspection = created.body.inspection as { id: string; status: string };
    assert.equal(inspection.status, "scheduled");
    inspectionId = inspection.id;
    const contractor = await h.call(P.contractor, "POST", `${base}/inspections`, {
      inspectionType: "tecnica",
    });
    assert.equal(contractor.statusCode, 403);
    const outsider = await h.call(P.control, "POST", `${base}/inspections`, {
      inspectionType: "tecnica",
      inspectorId: P.gobernanza,
    });
    assert.equal(outsider.statusCode, 409);
    const badDate = await h.call(P.control, "POST", `${base}/inspections`, {
      inspectionType: "tecnica",
      scheduledAt: "mañana",
    });
    assert.equal(badDate.statusCode, 400);
    const missing = await h.call(P.control, "POST", `/api/projects/${MISSING}/inspections`, {
      inspectionType: "tecnica",
    });
    assert.equal(missing.statusCode, 404);
  });

  it("GET: interna con nombre del inspector; el propietario 403", async () => {
    const res = await h.call(P.contractor, "GET", `${base}/inspections?status=scheduled`);
    assert.equal(res.statusCode, 200);
    const rows = res.body.inspections as { id: string; inspector_name: string | null }[];
    assert.equal(rows.find((r) => r.id === inspectionId)?.inspector_name, "Electricidad Demo");
    assert.equal((await h.call(P.owner, "GET", `${base}/inspections`)).statusCode, 403);
  });

  it("PATCH: completar exige hallazgos (409) y adjunta informe; 403; 404", async () => {
    const url = `/api/inspections/${inspectionId}`;
    assert.equal((await h.call(P.control, "PATCH", url, { status: "completed" })).statusCode, 409);
    assert.equal(
      (await h.call(P.electrica, "PATCH", url, { status: "completed", findings: "x" })).statusCode,
      403,
    );
    const report = await registerDoc(h, P.control, DEMO_PROJECT, "inspeccion", "Informe eléctrico");
    const done = await h.call(P.control, "PATCH", url, {
      status: "completed",
      findings: "Instalación conforme.",
      reportDocumentId: report.documentId,
    });
    assert.equal(done.statusCode, 200);
    const inspection = done.body.inspection as { status: string; report_document_id: string };
    assert.equal(inspection.status, "completed");
    assert.equal(inspection.report_document_id, report.documentId);
    assert.equal((await h.call(P.control, "PATCH", url, { status: "cancelled" })).statusCode, 409);
    assert.equal(
      (await h.call(P.control, "PATCH", `/api/inspections/${MISSING}`, { findings: "x" }))
        .statusCode,
      404,
    );
  });
});

describe("licencias", () => {
  let licenseId: string;

  it("GET: el propietario ve las licencias de su expediente; 404 si no es visible", async () => {
    const res = await h.call(P.owner, "GET", `${base}/licenses`);
    assert.equal(res.statusCode, 200);
    const licenses = res.body.licenses as {
      license_number: string;
      issued_by_name: string | null;
    }[];
    assert.deepEqual(
      licenses.map((l) => l.license_number),
      ["COSTASUR-LIC-0001"],
    );
    assert.equal(
      (await h.call(P.owner, "GET", `/api/projects/${MISSING}/licenses`)).statusCode,
      404,
    );
    assert.equal((await h.call(null, "GET", `${base}/licenses`)).statusCode, 401);
  });

  it("POST: Control emite (201); propietario 403; número duplicado 409; 400", async () => {
    const created = await h.call(P.control, "POST", `${base}/licenses`, {
      licenseType: "construccion",
      licenseNumber: "COSTASUR-LIC-0101",
      status: "issued",
      expiresAt: "2999-06-30",
    });
    assert.equal(created.statusCode, 201);
    const license = created.body.license as { id: string; issued_by: string };
    assert.equal(license.issued_by, P.control);
    licenseId = license.id;
    const owner = await h.call(P.owner, "POST", `${base}/licenses`, {
      licenseType: "otra",
      licenseNumber: "X-1",
    });
    assert.equal(owner.statusCode, 403);
    const duplicate = await h.call(P.control, "POST", `${base}/licenses`, {
      licenseType: "otra",
      licenseNumber: "COSTASUR-LIC-0001",
    });
    assert.equal(duplicate.statusCode, 409);
    const invalid = await h.call(P.control, "POST", `${base}/licenses`, {
      licenseType: "otra",
      licenseNumber: "con espacios",
    });
    assert.equal(invalid.statusCode, 400);
  });

  it("PATCH: suspender y revocar; transición inválida 409; 403; 404", async () => {
    const url = `/api/licenses/${licenseId}`;
    assert.equal(
      (await h.call(P.contractor, "PATCH", url, { status: "suspended" })).statusCode,
      403,
    );
    assert.equal((await h.call(P.control, "PATCH", url, { status: "draft" })).statusCode, 409);
    const suspended = await h.call(P.control, "PATCH", url, { status: "suspended" });
    assert.equal((suspended.body.license as { status: string }).status, "suspended");
    const revoked = await h.call(P.control, "PATCH", url, { status: "revoked" });
    assert.equal((revoked.body.license as { status: string }).status, "revoked");
    assert.equal((await h.call(P.control, "PATCH", url, { status: "issued" })).statusCode, 409);
    assert.equal(
      (await h.call(P.control, "PATCH", `/api/licenses/${MISSING}`, { status: "issued" }))
        .statusCode,
      404,
    );
  });
});
