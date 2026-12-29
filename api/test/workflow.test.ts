// Recorrido completo del workflow por la API (PRD §8): el propietario abre el expediente,
// Revisión Técnica aprueba las etapas, el propietario autoriza al contratista, Control de
// Obras aprueba el inicio y luego hay bitácora e incidencia. En cada paso se prueban los
// rechazos (400/401/403/404/409) de los endpoints de workflow.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { WorksRegistrationStatus } from "@cde/shared";
import {
  MISSING,
  P,
  adminQuery,
  completeStageSlots,
  openHarness,
  propertyIdOf,
  registerDoc,
  uploadCompanionDwg,
  type Harness,
} from "./projects.harness.js";

let h: Harness;
let projectId: string;

before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

const phase = async () =>
  (
    await adminQuery<{ phase: string }>(h, "select phase from public.projects where id = $1", [
      projectId,
    ])
  )[0]?.phase;

const review = (user: string, versionId: string, stage: string, decision = "aprobado") =>
  h.call(user, "POST", `/api/projects/${projectId}/reviews`, {
    documentVersionId: versionId,
    stage,
    decision,
    comment: "Revisión de prueba",
  });

describe("recorrido del workflow por la API", () => {
  it("1. el propietario abre el expediente sobre su lote", async () => {
    const lots = await h.call(P.owner, "GET", "/api/properties");
    const lot6 = (lots.body.properties as { id: string; property_code: string }[]).find(
      (p) => p.property_code === "DEMO-LOTE-006",
    )!.id;
    const res = await h.call(P.owner, "POST", "/api/projects", {
      propertyId: lot6,
      title: "Villa Lote 6 — Recorrido API",
      projectType: "obra_nueva",
      architectEmail: "architect.demo@costasur.com",
    });
    assert.equal(res.statusCode, 201);
    projectId = (res.body.project as { id: string }).id;
    assert.equal(await phase(), "autorizacion_inicial");
  });

  it("2. autorización inicial: rechazos de POST /reviews y aprobación de Revisión Técnica", async () => {
    const letter = await registerDoc(
      h,
      P.owner,
      projectId,
      "autorizacion",
      "Carta de autorización",
    );

    const invalid = await h.call(P.review, "POST", `/api/projects/${projectId}/reviews`, {
      documentVersionId: letter.versionId,
      stage: "autorizacion",
      decision: "quizas",
    });
    assert.equal(invalid.statusCode, 400);
    assert.equal((await review(P.review, letter.versionId, "anteproyecto")).statusCode, 409);
    assert.equal((await review(P.owner, letter.versionId, "autorizacion")).statusCode, 403);
    assert.equal((await review(P.legal, letter.versionId, "autorizacion")).statusCode, 403);
    const missing = await h.call(P.review, "POST", `/api/projects/${MISSING}/reviews`, {
      documentVersionId: letter.versionId,
      stage: "autorizacion",
      decision: "aprobado",
    });
    assert.equal(missing.statusCode, 404);
    assert.equal((await review(P.review, MISSING, "autorizacion")).statusCode, 404);
    const anonymous = await h.call(null, "POST", `/api/projects/${projectId}/reviews`, {});
    assert.equal(anonymous.statusCode, 401);

    const ok = await review(P.review, letter.versionId, "autorizacion");
    assert.equal(ok.statusCode, 201);
    assert.equal((ok.body.project as { phase: string }).phase, "anteproyecto");
    assert.equal((await review(P.review, letter.versionId, "autorizacion")).statusCode, 409);
  });

  it("3. anteproyecto y planos técnicos aprobados por Revisión Técnica", async () => {
    // El Formulario de Entrega es siempre obligatorio: sin él, el anteproyecto no cierra.
    const form = await registerDoc(h, P.architect, projectId, "formulario_entrega", "Formulario");
    assert.equal((await review(P.review, form.versionId, "anteproyecto")).statusCode, 201);
    assert.equal(await phase(), "anteproyecto");
    // [0087] Las demás hojas: cada espacio cargado (o «no aplica») y aprobado por Revisión Técnica.
    await completeStageSlots(h, projectId, { approver: P.review });
    // R2.3: Comité de Diseño (Revisión Técnica) y Directorio (Administración) con su carta.
    assert.equal(await phase(), "revision_tecnica");
    const committee = await h.call(
      P.review,
      "POST",
      `/api/projects/${projectId}/comite/recomendacion`,
      {
        recommendation: "favorable",
      },
    );
    assert.equal(committee.statusCode, 200);
    const letter = await registerDoc(h, P.admin, projectId, "carta_directorio", "Carta");
    await h.db.query("select set_config('app.user_id', $1, true)", [P.admin]);
    await h.db.query("select app.record_board_decision($1, 'aprobado', null, $2)", [
      projectId,
      letter.documentId,
    ]);
    assert.equal(await phase(), "planos_tecnicos");

    // R2.4: estructurales aprobados por Arquitectura y programa de áreas del ejecutivo.
    const structural = await registerDoc(h, P.architect, projectId, "estructural", "Estructurales");
    // [0087] Se sella el PDF con el DWG de su hoja cargado.
    await uploadCompanionDwg(h, P.architect, projectId, structural.documentId);
    assert.equal((await review(P.review, structural.versionId, "planos_tecnicos")).statusCode, 201);
    const areas = await h.call(P.architect, "POST", `/api/projects/${projectId}/areas-ejecutivas`, {
      huella_m2: 300,
      construccion_total_m2: 450,
    });
    assert.equal(areas.statusCode, 200);
    assert.equal((areas.body.declared as { accepted: boolean }).accepted, true);

    // [0087] Las demás hojas del juego ejecutivo; con la última aprobación, la etapa cierra.
    await completeStageSlots(h, projectId);
    assert.equal(await phase(), "inicio_obra");
    const [status] = await adminQuery<{ operational_status: string }>(
      h,
      "select operational_status from public.projects where id = $1",
      [projectId],
    );
    assert.equal(status?.operational_status, "aprobado");
  });

  it("GET /reviews: interno; el propietario recibe 403", async () => {
    const res = await h.call(P.architect, "GET", `/api/projects/${projectId}/reviews`);
    assert.equal(res.statusCode, 200);
    const reviews = res.body.reviews as {
      decision: string;
      reviewer_name: string;
      document_title: string;
    }[];
    // Carta, formulario, hojas del anteproyecto y estructurales: Revisión Técnica. [0087] Las
    // demás hojas del juego ejecutivo las aprobó la prueba como Administración.
    for (const title of ["Formulario", "Estructurales"]) {
      assert.ok(
        reviews.some(
          (r) => r.document_title === title && r.reviewer_name === "Revisión Técnica Demo",
        ),
        title,
      );
    }
    const stage = await h.call(
      P.architect,
      "GET",
      `/api/projects/${projectId}/reviews?stage=anteproyecto`,
    );
    // Formulario de Entrega y cada hoja del anteproyecto, todas de Revisión Técnica.
    const ante = stage.body.reviews as { reviewer_name: string }[];
    assert.ok(ante.length >= 2);
    assert.ok(ante.every((r) => r.reviewer_name === "Revisión Técnica Demo"));
    assert.equal(
      (await h.call(P.owner, "GET", `/api/projects/${projectId}/reviews`)).statusCode,
      403,
    );
    assert.equal(
      (await h.call(P.review, "GET", `/api/projects/${MISSING}/reviews`)).statusCode,
      404,
    );
    assert.equal(
      (await h.call(P.review, "GET", `/api/projects/${projectId}/reviews?stage=x`)).statusCode,
      400,
    );
  });

  it("4. el propietario autoriza al contratista", async () => {
    const url = `/api/projects/${projectId}/contractor`;
    const body = { contractorEmail: "contractor.demo@costasur.com" };
    assert.equal((await h.call(P.architect, "POST", url, body)).statusCode, 403);
    assert.equal(
      (await h.call(P.owner, "POST", url, { contractorEmail: "no-es-correo" })).statusCode,
      400,
    );
    const notContractor = await h.call(P.owner, "POST", url, {
      contractorEmail: "architect.demo@costasur.com",
    });
    assert.equal(notContractor.statusCode, 409);
    assert.equal(
      (await h.call(P.owner, "POST", `/api/projects/${MISSING}/contractor`, body)).statusCode,
      404,
    );
    assert.equal((await h.call(null, "POST", url, body)).statusCode, 401);

    const res = await h.call(P.owner, "POST", url, body);
    assert.equal(res.statusCode, 200);
    const member = res.body.member as { user_id: string; status: string; membership_role: string };
    assert.equal(member.user_id, P.contractor);
    assert.equal(member.status, "active");
  });

  it("5. el contratista solicita el inicio de obra y Control de Obras lo aprueba", async () => {
    const url = `/api/projects/${projectId}/requests`;
    const early = await h.call(P.contractor, "POST", url, { requestType: "vaciado_hormigon" });
    assert.equal(early.statusCode, 409, "los vaciados requieren obra activa");
    const created = await h.call(P.contractor, "POST", url, {
      requestType: "inicio_obra",
      description: "Listos para iniciar.",
    });
    assert.equal(created.statusCode, 201);
    const requestId = (created.body.request as { id: string }).id;
    const duplicate = await h.call(P.contractor, "POST", url, { requestType: "inicio_obra" });
    assert.equal(duplicate.statusCode, 409);

    const resolve = `/api/requests/${requestId}/resolve`;
    assert.equal(
      (await h.call(P.contractor, "POST", resolve, { status: "approved" })).statusCode,
      403,
    );
    // R3.1: sin el Registro de Obra 01.05 completo, Control no puede aprobar el inicio.
    const early409 = await h.call(P.control, "POST", resolve, { status: "approved" });
    assert.equal(early409.statusCode, 409);
    assert.match(String(early409.body.error), /Aceptación del propietario/);

    const reg = `/api/projects/${projectId}/registro-obra`;
    const initial = (await h.call(P.owner, "GET", reg)).body as unknown as WorksRegistrationStatus;
    assert.equal(initial.registration, null);
    assert.equal(initial.fee_reference_rd, 1000);
    const data = {
      workType: "construccion_villa",
      estimatedEndDate: "2099-12-31",
      contractorTaxId: "1-00-00000-1",
      contractorRepresentative: "Ing. Tomás Rivas Almonte",
      platformCode: "PC-2026-0042",
    };
    assert.equal(
      (await h.call(P.contractor, "PATCH", reg, { ...data, workType: "x" })).statusCode,
      400,
    );
    assert.equal((await h.call(P.architect, "PATCH", reg, data)).statusCode, 403);
    assert.equal((await h.call(P.contractor, "PATCH", reg, data)).statusCode, 200);
    await registerDoc(h, P.contractor, projectId, "cronograma", "Cronograma");
    await registerDoc(h, P.owner, projectId, "comprobante_tasa", "Comprobante");
    assert.equal((await h.call(P.owner, "POST", `${reg}/aceptar`)).statusCode, 200);
    assert.equal((await h.call(P.control, "POST", `${reg}/aceptar`)).statusCode, 403);
    const checks = `${reg}/comprobaciones`;
    assert.equal((await h.call(P.owner, "POST", checks, { check: "no_objecion" })).statusCode, 403);
    assert.equal(
      (await h.call(P.control, "POST", checks, { check: "no_objecion" })).statusCode,
      200,
    );
    assert.equal(
      (await h.call(P.control, "POST", checks, { check: "reunion_sitio", on: "2026-11-02" }))
        .statusCode,
      200,
    );
    const one = (await h.call(P.control, "GET", reg)).body as unknown as WorksRegistrationStatus;
    assert.deepEqual(one.missing, ["Aceptación del contratista"]);
    const noLicense = await h.call(P.control, "POST", `${reg}/licencia`);
    assert.equal(noLicense.statusCode, 409, "sin las dos aceptaciones no hay licencia");
    assert.equal((await h.call(P.contractor, "POST", `${reg}/aceptar`)).statusCode, 200);

    const approved = await h.call(P.control, "POST", resolve, {
      status: "approved",
      comment: "Ok",
    });
    assert.equal(approved.statusCode, 200);
    assert.equal(await phase(), "obra_activa");
    const after = (await h.call(P.owner, "GET", reg)).body as unknown as WorksRegistrationStatus;
    assert.ok(after.registration?.license_id, "la licencia queda en el registro");
  });

  it("6. bitácora del contratista: el avance físico del expediente sube", async () => {
    const url = `/api/projects/${projectId}/logbook`;
    const res = await h.call(P.contractor, "POST", url, {
      progressPercent: 20,
      title: "Replanteo y excavación",
      description: "Replanteo validado y excavación de zapatas.",
      weather: "Soleado",
    });
    assert.equal(res.statusCode, 201);
    const detail = await h.call(P.owner, "GET", `/api/projects/${projectId}`);
    assert.equal(
      Number((detail.body.project as { progress_percent: string }).progress_percent),
      20,
    );
  });

  it("7. incidencia del contratista resuelta y cerrada por Control de Obras", async () => {
    const created = await h.call(P.contractor, "POST", `/api/projects/${projectId}/incidents`, {
      severity: "high",
      title: "Nivel freático alto",
      description: "Agua en zanja de la zapata Z-3.",
    });
    assert.equal(created.statusCode, 201);
    const url = `/api/incidents/${(created.body.incident as { id: string }).id}`;
    assert.equal(
      (await h.call(P.contractor, "PATCH", url, { status: "resolved" })).statusCode,
      403,
    );
    const resolved = await h.call(P.control, "PATCH", url, {
      status: "resolved",
      resolution: "Bombeo y drenaje provisional.",
    });
    assert.equal(resolved.statusCode, 200);
    const closed = await h.call(P.control, "PATCH", url, { status: "closed" });
    assert.equal((closed.body.incident as { status: string }).status, "closed");
  });

  it("8. Control de Obras gestiona el estado operativo", async () => {
    const url = `/api/projects/${projectId}/status`;
    assert.equal((await h.call(P.contractor, "POST", url, { status: "critica" })).statusCode, 403);
    assert.equal((await h.call(P.control, "POST", url, { status: "archivada" })).statusCode, 400);
    assert.equal(
      (await h.call(P.control, "POST", `/api/projects/${MISSING}/status`, { status: "critica" }))
        .statusCode,
      404,
    );
    const critical = await h.call(P.control, "POST", url, { status: "critica", comment: "Agua" });
    assert.equal(critical.statusCode, 200);
    assert.equal(
      (critical.body.project as { operational_status: string }).operational_status,
      "critica",
    );
  });

  it("409 al cambiar el estado operativo fuera de la obra", async () => {
    // Otra propiedad libre del propietario: la del expediente ya tiene uno abierto (0084).
    const fresh = await h.call(P.owner, "POST", "/api/projects", {
      propertyId: await propertyIdOf(h, "DEMO-LOTE-008"),
      title: "Casa futura",
      projectType: "obra_nueva",
      architectEmail: "architect.demo@costasur.com",
    });
    const id = (fresh.body.project as { id: string }).id;
    const res = await h.call(P.control, "POST", `/api/projects/${id}/status`, {
      status: "critica",
    });
    assert.equal(res.statusCode, 409);
  });

  it("GET /events: el propietario solo ve los eventos marcados para él", async () => {
    const internal = await h.call(
      P.architect,
      "GET",
      `/api/projects/${projectId}/events?limit=100`,
    );
    const owner = await h.call(P.owner, "GET", `/api/projects/${projectId}/events?limit=100`);
    assert.equal(internal.statusCode, 200);
    assert.equal(owner.statusCode, 200);
    const internalEvents = internal.body.events as {
      event_type: string;
      visible_to_owner: boolean;
    }[];
    const ownerEvents = owner.body.events as { event_type: string; visible_to_owner: boolean }[];
    assert.ok(internalEvents.some((e) => e.event_type === "review_submitted"));
    assert.ok(ownerEvents.length > 0 && ownerEvents.length < internalEvents.length);
    assert.ok(ownerEvents.every((e) => e.visible_to_owner));
    assert.ok(ownerEvents.some((e) => e.event_type === "contractor_authorized"));

    const page = await h.call(P.architect, "GET", `/api/projects/${projectId}/events?limit=2`);
    assert.equal((page.body.events as unknown[]).length, 2);
    const next = await h.call(
      P.architect,
      "GET",
      `/api/projects/${projectId}/events?limit=2&cursor=${page.body.nextCursor as string}`,
    );
    const firstIds = (page.body.events as { id: string }[]).map((e) => e.id);
    assert.ok((next.body.events as { id: string }[]).every((e) => !firstIds.includes(e.id)));

    assert.equal(
      (await h.call(P.contractor, "GET", `/api/projects/${MISSING}/events`)).statusCode,
      404,
    );
    assert.equal((await h.call(null, "GET", `/api/projects/${projectId}/events`)).statusCode, 401);
  });
});
