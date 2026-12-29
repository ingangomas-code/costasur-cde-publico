// «+ Solicitudes» del expediente abierto y Certificado de Terminación de Obra (migración 0084).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { ClosureStatus, ProjectSolicitudes, SolicitudInboxItem } from "@cde/shared";
import { DEMO_PROJECT, P, openHarness, propertyIdOf, type Harness } from "./projects.harness.js";

let h: Harness;
before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

const URL = `/api/projects/${DEMO_PROJECT}/solicitudes`;

describe("menú y solicitudes del expediente por la API", () => {
  it("el propietario ve su menú; un departamento no tiene menú", async () => {
    const owner = (await h.call(P.owner, "GET", URL)).body as unknown as ProjectSolicitudes;
    assert.equal(owner.role, "propietario");
    assert.ok(owner.menu.find((m) => m.key === "propuesta")?.enabled);
    const control = (await h.call(P.control, "GET", URL)).body as unknown as ProjectSolicitudes;
    assert.equal(control.role, null);
    assert.equal((await h.call(null, "GET", URL)).statusCode, 401);
  });

  it("propuesta del contratista → bandeja de Arquitectura → aceptada", async () => {
    const created = await h.call(P.contractor, "POST", `/api/projects/${DEMO_PROJECT}/propuestas`, {
      description: "Cambiar la carpintería de las ventanas del segundo nivel",
    });
    assert.equal(created.statusCode, 201);
    const proposal = (created.body as unknown as ProjectSolicitudes).proposals[0]!;
    assert.equal(proposal.proposer_role, "contratista");
    assert.equal(
      (
        await h.call(P.architect, "POST", `/api/propuestas/${proposal.id}/decision`, {
          accept: true,
        })
      ).statusCode,
      403,
    );
    const inbox = (await h.call(P.review, "GET", "/api/solicitudes/bandeja")).body
      .items as SolicitudInboxItem[];
    assert.ok(inbox.some((i) => i.id === proposal.id));
    const decided = await h.call(P.review, "POST", `/api/propuestas/${proposal.id}/decision`, {
      accept: true,
    });
    assert.equal(decided.statusCode, 200);
    const after = (decided.body as unknown as ProjectSolicitudes).proposals.find(
      (p) => p.id === proposal.id,
    )!;
    assert.equal(after.status, "aceptada");
    assert.ok(after.modification_id);
  });

  it("solicitud fuera de horario: 400 sin datos, 409 sin fecha; Control la aprueba", async () => {
    assert.equal(
      (await h.call(P.contractor, "POST", URL, { type: "fuera_horario" })).statusCode,
      400,
    );
    const noDate = await h.call(P.contractor, "POST", URL, {
      type: "fuera_horario",
      subject: "Domingo",
      details: "Vaciado de la losa el domingo",
    });
    assert.equal(noDate.statusCode, 409);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const created = await h.call(P.contractor, "POST", URL, {
      type: "fuera_horario",
      subject: "Vaciado el domingo",
      details: "Vaciado continuo de la losa del segundo nivel",
      dateFrom: tomorrow,
      timeFrom: "07:00",
      timeTo: "13:00",
    });
    assert.equal(created.statusCode, 201);
    const request = (created.body as unknown as ProjectSolicitudes).requests[0]!;
    assert.equal(request.department, "control_obras");
    const decided = await h.call(P.control, "POST", `/api/solicitudes/${request.id}/decision`, {
      approve: true,
      note: "De 7 a 1",
    });
    assert.equal(decided.statusCode, 200);
    const after = (decided.body as unknown as ProjectSolicitudes).requests.find(
      (r) => r.id === request.id,
    )!;
    assert.equal(after.status, "aprobada");
  });

  it("un trámite nuevo sobre una propiedad con expediente abierto responde 409", async () => {
    const res = await h.call(P.owner, "POST", "/api/projects", {
      propertyId: await propertyIdOf(h, "DEMO-VILLA-001"),
      title: "Piscina",
      projectType: "paisajismo",
      architectEmail: "architect.demo@costasur.com",
    });
    assert.equal(res.statusCode, 409);
    assert.match(String(res.body.error), /Solicitudes/);
  });
});

describe("certificado de terminación por la API", () => {
  it("fuera del cierre no se verifica; el estado trae los 11 puntos y el permiso", async () => {
    const status = (await h.call(P.control, "GET", `/api/projects/${DEMO_PROJECT}/cierre`))
      .body as unknown as ClosureStatus;
    assert.equal(status.checklist.length, 11);
    assert.equal(status.can_verify, false);
    const res = await h.call(
      P.control,
      "PUT",
      `/api/projects/${DEMO_PROJECT}/cierre/verificacion`,
      {
        items: [],
      },
    );
    assert.equal(res.statusCode, 409);
  });

  it("sin certificado emitido: 404 en el PDF y en la verificación pública", async () => {
    assert.equal(
      (await h.call(P.owner, "GET", `/api/projects/${DEMO_PROJECT}/cierre/certificado.pdf`))
        .statusCode,
      404,
    );
    assert.equal((await h.call(null, "GET", "/api/verificar/certificado/nope")).statusCode, 404);
    assert.equal(
      (await h.call(null, "GET", `/api/verificar/certificado/${"a".repeat(32)}`)).statusCode,
      404,
    );
  });
});
