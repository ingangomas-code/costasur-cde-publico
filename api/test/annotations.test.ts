// Anotaciones por versión y página, con RLS. Requiere: npm run db:up && npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { FastifyInstance } from "fastify";
import {
  as,
  DEMO_PROJECT,
  MISSING_ID,
  multipartBody,
  P,
  openHarnessC,
  type HarnessC,
  tinyPdf,
} from "./helpers-c.js";

let h: HarnessC;
let app: FastifyInstance;
let versionId: string;

before(async () => {
  h = await openHarnessC();
  app = h.app;
  // Documento visible para el propietario, para probar qué anotaciones ve.
  const body = multipartBody(
    { category: "fotografia", title: "Anotaciones", visibleToOwner: "true" },
    { name: "anotar.pdf", content: tinyPdf("anotar") },
  );
  const res = await app.inject({
    method: "POST",
    url: `/api/projects/${DEMO_PROJECT}/documents`,
    payload: body.payload,
    headers: { ...body.headers, ...as(P.contractor) },
  });
  assert.equal(res.statusCode, 201, res.body);
  versionId = res.json().version.id;
  // [0011] El propietario solo ve la versión vigente publicada: Administración la publica.
  const approved = await app.inject({
    method: "POST",
    url: `/api/projects/${DEMO_PROJECT}/reviews`,
    headers: as(P.admin),
    payload: { documentVersionId: versionId, stage: "inicio_obra", decision: "aprobado" },
  });
  assert.equal(approved.statusCode, 201, approved.body);
});
after(async () => {
  await h.close();
});

const url = () => `/api/document-versions/${versionId}/annotations`;

describe("anotaciones", () => {
  let internalId: string;
  let publishedId: string;

  it("Control de Obras anota una página (201) y Revisión Técnica publica otra", async () => {
    const internal = await app.inject({
      method: "POST",
      url: url(),
      headers: as(P.control),
      payload: {
        pageNumber: 2,
        annotationType: "rectangle",
        x: 10.5,
        y: 20,
        width: 30,
        height: 15.25,
        content: "Revisar junta de dilatación",
      },
    });
    assert.equal(internal.statusCode, 201, internal.body);
    const created = internal.json().annotation;
    internalId = created.id;
    assert.equal(created.page_number, 2);
    assert.equal(created.x, 10.5);
    assert.equal(created.visibility, "internal");
    assert.equal(created.author_name, "Control de Obras Demo");

    const published = await app.inject({
      method: "POST",
      url: url(),
      headers: as(P.review),
      payload: { annotationType: "note", content: "Fachada lista", visibility: "published" },
    });
    assert.equal(published.statusCode, 201);
    publishedId = published.json().annotation.id;
  });

  it("[0091] el arquitecto y el contratista no marcan ni comentan (403)", async () => {
    for (const persona of [P.architect, P.contractor]) {
      const res = await app.inject({
        method: "POST",
        url: url(),
        headers: as(persona),
        payload: { annotationType: "comment", content: "No debería" },
      });
      assert.equal(res.statusCode, 403, res.body);
    }
  });

  it("lista por página y el propietario solo ve las publicadas", async () => {
    const page2 = await app.inject({
      method: "GET",
      url: `${url()}?page=2`,
      headers: as(P.control),
    });
    assert.deepEqual(
      page2.json().annotations.map((a: { id: string }) => a.id),
      [internalId],
    );
    const owner = await app.inject({ method: "GET", url: url(), headers: as(P.owner) });
    assert.equal(owner.statusCode, 200);
    assert.deepEqual(
      owner.json().annotations.map((a: { id: string }) => a.id),
      [publishedId],
    );
  });

  it("400 con cuerpo inválido, 401 sin sesión, 403 al propietario, 404 si no existe", async () => {
    const invalid = await app.inject({
      method: "POST",
      url: url(),
      headers: as(P.control),
      payload: { annotationType: "dibujo", pageNumber: 0 },
    });
    assert.equal(invalid.statusCode, 400);
    const anonymous = await app.inject({ method: "GET", url: url() });
    assert.equal(anonymous.statusCode, 401);
    const owner = await app.inject({
      method: "POST",
      url: url(),
      headers: as(P.owner),
      payload: { annotationType: "comment", content: "Quiero comentar" },
    });
    assert.equal(owner.statusCode, 403);
    const missing = await app.inject({
      method: "GET",
      url: `/api/document-versions/${MISSING_ID}/annotations`,
      headers: as(P.admin),
    });
    assert.equal(missing.statusCode, 404);
  });

  it("PATCH: solo el autor (o Administración) cambia estado y contenido", async () => {
    const other = await app.inject({
      method: "PATCH",
      url: `/api/annotations/${internalId}`,
      headers: as(P.review),
      payload: { status: "resolved" },
    });
    assert.equal(other.statusCode, 403, "la ve, pero no es su autor");
    // [0011] El contratista ya no ve anotaciones internas ajenas.
    const contractor = await app.inject({
      method: "PATCH",
      url: `/api/annotations/${internalId}`,
      headers: as(P.contractor),
      payload: { status: "resolved" },
    });
    assert.equal(contractor.statusCode, 404);
    const empty = await app.inject({
      method: "PATCH",
      url: `/api/annotations/${internalId}`,
      headers: as(P.control),
      payload: {},
    });
    assert.equal(empty.statusCode, 400);
    const author = await app.inject({
      method: "PATCH",
      url: `/api/annotations/${internalId}`,
      headers: as(P.control),
      payload: { status: "resolved", content: "Junta corregida" },
    });
    assert.equal(author.statusCode, 200, author.body);
    assert.equal(author.json().annotation.status, "resolved");
    assert.equal(author.json().annotation.content, "Junta corregida");
    const hidden = await app.inject({
      method: "PATCH",
      url: `/api/annotations/${internalId}`,
      headers: as(P.owner),
      payload: { status: "archived" },
    });
    assert.equal(hidden.statusCode, 404, "el propietario no ve la anotación interna");
  });
});

describe("[0091] comentarios bajo el plano: hilos y respuestas", () => {
  let documentId: string;
  let commentId: string;

  before(async () => {
    const version = await app.inject({
      method: "GET",
      url: `/api/document-versions/${versionId}/annotations`,
      headers: as(P.admin),
    });
    assert.equal(version.statusCode, 200);
    const detail = await app.inject({
      method: "GET",
      url: `/api/projects/${DEMO_PROJECT}/documents?limit=100`,
      headers: as(P.admin),
    });
    const found = (detail.json().documents as { id: string; current_version_id: string }[]).find(
      (d) => d.current_version_id === versionId,
    );
    assert.ok(found, "documento de la prueba");
    documentId = found.id;
    const created = await app.inject({
      method: "POST",
      url: url(),
      headers: as(P.review),
      payload: {
        annotationType: "comment",
        content: "Indicar el NPT",
        visibility: "project_members",
      },
    });
    assert.equal(created.statusCode, 201, created.body);
    commentId = created.json().annotation.id;
  });

  it("el contratista responde (201); el propietario ni lo ve (404)", async () => {
    const reply = await app.inject({
      method: "POST",
      url: `/api/annotations/${commentId}/replies`,
      headers: as(P.contractor),
      payload: { content: "Confirmado en sitio" },
    });
    assert.equal(reply.statusCode, 201, reply.body);
    assert.equal(reply.json().reply.author_label, "Contratista");
    assert.equal(reply.json().reply.content, "Confirmado en sitio");
    const owner = await app.inject({
      method: "POST",
      url: `/api/annotations/${commentId}/replies`,
      headers: as(P.owner),
      payload: { content: "Quiero responder" },
    });
    assert.equal(owner.statusCode, 404, "no ve la conversación de la revisión");
    const empty = await app.inject({
      method: "POST",
      url: `/api/annotations/${commentId}/replies`,
      headers: as(P.contractor),
      payload: { content: "   " },
    });
    assert.equal(empty.statusCode, 400);
  });

  it("los hilos del documento traen versión, firma y respuestas; el propietario no los ve", async () => {
    const owner = await app.inject({
      method: "GET",
      url: `/api/documents/${documentId}/annotations`,
      headers: as(P.owner),
    });
    assert.equal(owner.statusCode, 200, owner.body);
    assert.ok(
      !(owner.json().annotations as { id: string }[]).some((a) => a.id === commentId),
      "el propietario ve el plano y su estado, no la conversación",
    );
    const res = await app.inject({
      method: "GET",
      url: `/api/documents/${documentId}/annotations`,
      headers: as(P.contractor),
    });
    assert.equal(res.statusCode, 200, res.body);
    const thread = (
      res.json().annotations as {
        id: string;
        version_number: number;
        author_label: string;
        author_name: string | null;
        replies: { author_label: string; content: string }[];
      }[]
    ).find((a) => a.id === commentId);
    assert.ok(thread, "el contratista lee el comentario");
    assert.equal(thread.version_number, 1);
    assert.equal(thread.author_name, null, "sin datos de la persona");
    assert.notEqual(thread.author_label, "Participante");
    assert.deepEqual(
      thread.replies.map((r) => [r.author_label, r.content]),
      [["Contratista", "Confirmado en sitio"]],
    );
    const missing = await app.inject({
      method: "GET",
      url: `/api/documents/${MISSING_ID}/annotations`,
      headers: as(P.admin),
    });
    assert.equal(missing.statusCode, 404);
  });
});
