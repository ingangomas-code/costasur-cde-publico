// /api/projects/:id/autorizacion: autorización del propietario con evidencia (R2.1, 0056).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { ProjectAuthorizationResponse } from "@cde/shared";
import {
  P,
  openHarness,
  propertyIdOf,
  registerDoc,
  releaseTestProjects,
  type Harness,
} from "./projects.harness.js";

let h: Harness;
let lot6: string;
before(async () => {
  h = await openHarness();
  lot6 = await propertyIdOf(h, "DEMO-LOTE-006");
});
after(async () => {
  await h.close();
});

async function newProject(): Promise<string> {
  await releaseTestProjects(h);
  const res = await h.call(P.owner, "POST", "/api/projects", {
    propertyId: lot6,
    title: "Autorización por la API",
    projectType: "obra_nueva",
    architectEmail: "architect.demo@costasur.com",
  });
  assert.equal(res.statusCode, 201);
  return (res.body.project as { id: string }).id;
}

const url = (id: string, rest = "") => `/api/projects/${id}/autorizacion${rest}`;

describe("autorización en el CDE", () => {
  it("el propietario ve al arquitecto como candidato y confirma: el expediente avanza", async () => {
    const id = await newProject();
    const before = (await h.call(P.owner, "GET", url(id)))
      .body as unknown as ProjectAuthorizationResponse;
    assert.equal(before.current, null);
    assert.equal(before.track, "mayor");
    assert.equal(before.phase, "autorizacion_inicial");
    assert.deepEqual(
      before.candidates.map((c) => [c.user_id, c.membership_role]),
      [[P.architect, "arquitecto"]],
    );

    const confirm = await h.call(P.owner, "POST", url(id, "/confirmar"), {
      professionalId: P.architect,
      license: "F-1234",
      scope: "todo",
    });
    assert.equal(confirm.statusCode, 200);
    assert.equal((confirm.body.project as { phase: string }).phase, "anteproyecto");

    const after = (await h.call(P.architect, "GET", url(id)))
      .body as unknown as ProjectAuthorizationResponse;
    assert.equal(after.current?.evidence_type, "cde");
    assert.equal(after.current?.professional_name, "Arquitecto Demo");
    assert.deepEqual(after.current?.submitter_ids, [P.architect]);
  });

  it("401 sin sesión, 403 si no es el propietario, 400 con datos malos; después se cambia", async () => {
    const id = await newProject();
    const input = { professionalId: P.architect, scope: "todo" };
    assert.equal((await h.call(null, "POST", url(id, "/confirmar"), input)).statusCode, 401);
    assert.equal((await h.call(P.review, "POST", url(id, "/confirmar"), input)).statusCode, 403);
    assert.equal(
      (await h.call(P.owner, "POST", url(id, "/confirmar"), { ...input, scope: "otro" }))
        .statusCode,
      400,
    );
    // Alcance que no existe en la vía del trámite (obra nueva no tiene «registro»): 400.
    assert.equal(
      (await h.call(P.owner, "POST", url(id, "/confirmar"), { ...input, scope: "registro" }))
        .statusCode,
      400,
    );
    assert.equal((await h.call(P.owner, "POST", url(id, "/confirmar"), input)).statusCode, 200);
    // Después, el propietario la cambia: 200 y la fase no se mueve.
    const change = await h.call(P.owner, "POST", url(id, "/confirmar"), {
      ...input,
      scope: "tecnicos",
    });
    assert.equal(change.statusCode, 200);
    assert.equal((change.body.project as { phase: string }).phase, "anteproyecto");
  });
});

describe("evidencia por correo o carta", () => {
  it("correo de un remitente distinto al propietario: 201 con aviso; Revisión Técnica la ve", async () => {
    const id = await newProject();
    const letter = await registerDoc(h, P.architect, id, "autorizacion", "Correo F-27");
    const res = await h.call(P.architect, "POST", url(id, "/evidencia"), {
      documentId: letter.documentId,
      evidenceType: "correo",
      senderEmail: "laura.mendez@ejemplo.test",
      professionalId: P.architect,
      scope: "todo",
      authorizedOn: "2026-11-11",
    });
    assert.equal(res.statusCode, 201);
    assert.equal((res.body.authorization as { sender_matches: boolean }).sender_matches, false);

    const seen = (await h.call(P.review, "GET", url(id)))
      .body as unknown as ProjectAuthorizationResponse;
    assert.equal(seen.pending?.evidence_type, "correo");
    assert.equal(seen.pending?.sender_matches, false);
    assert.equal(seen.pending?.document_title, "Correo F-27");
    assert.equal(seen.current, null);
  });

  it("el contratista ajeno no tipifica (403); un correo sin remitente es 400", async () => {
    const id = await newProject();
    const letter = await registerDoc(h, P.architect, id, "autorizacion", "Carta");
    const input = {
      documentId: letter.documentId,
      evidenceType: "correo",
      professionalId: P.architect,
      scope: "todo",
      authorizedOn: "2026-11-11",
    };
    assert.equal(
      (await h.call(P.contractor, "POST", url(id, "/evidencia"), input)).statusCode,
      403,
    );
    assert.equal((await h.call(P.architect, "POST", url(id, "/evidencia"), input)).statusCode, 400);
  });
});
