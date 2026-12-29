// Documentos: subida real, versionado, envío a revisión, descarga con Range y limpieza
// del almacén cuando la BD rechaza. Requiere: npm run db:up && npm run db:reset
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import type { FastifyInstance } from "fastify";
import {
  as,
  DEMO_PROJECT,
  listFiles,
  MISSING_ID,
  multipartBody,
  P,
  PNG_BYTES,
  openHarnessC,
  type HarnessC,
  tinyPdf,
} from "./helpers-c.js";

let h: HarnessC;
let app: FastifyInstance;
let storageDir: string;

before(async () => {
  h = await openHarnessC(1); // límite de 1 MB para probar el 413
  app = h.app;
  storageDir = h.storageDir;
});
after(async () => {
  await h.close();
});

function upload(
  userId: string | null,
  url: string,
  fields: Record<string, string>,
  file?: { name: string; content: Buffer },
) {
  const body = multipartBody(fields, file);
  return app.inject({
    method: "POST",
    url,
    payload: body.payload,
    headers: { ...body.headers, ...(userId ? as(userId) : {}) },
  });
}

const projectDocs = `/api/projects/${DEMO_PROJECT}/documents`;
const pdf = tinyPdf("Fotografía de avance");

describe("documentos: subida y versionado", () => {
  let documentId: string;
  let v1: string;
  let v2: string;

  it("401 sin sesión, antes de leer el archivo", async () => {
    const res = await upload(
      null,
      projectDocs,
      { category: "fotografia", title: "X" },
      {
        name: "a.pdf",
        content: pdf,
      },
    );
    assert.equal(res.statusCode, 401);
  });

  it("el contratista sube un PDF real (v1) con sha256 y ruta derivada de ids", async () => {
    const res = await upload(
      P.contractor,
      projectDocs,
      { category: "fotografia", title: "Avance de losa", visibleToOwner: "false" },
      { name: "Avance de losa (1).pdf", content: pdf },
    );
    assert.equal(res.statusCode, 201, res.body);
    const body = res.json();
    documentId = body.document.id;
    v1 = body.version.id;
    assert.equal(body.version.version_number, 1);
    assert.equal(body.version.mime_type, "application/pdf");
    assert.equal(body.version.file_size_bytes, pdf.length);
    assert.equal(body.version.checksum_sha256, createHash("sha256").update(pdf).digest("hex"));
    assert.equal(body.version.original_filename, "Avance de losa (1).pdf");
    assert.equal(body.version.cde_state, "shared");
    assert.equal("storage_path" in body.version, false, "la ruta interna no se expone");

    const files = await listFiles(storageDir);
    const expected = `${DEMO_PROJECT}/${documentId}/${v1}_Avance_de_losa_1_.pdf`;
    assert.ok(files.includes(expected), `${expected} en ${files.join(", ")}`);
    assert.deepEqual(await readFile(join(storageDir, ...expected.split("/"))), pdf);
  });

  it("lista los documentos del expediente con su versión vigente", async () => {
    const res = await app.inject({
      method: "GET",
      url: `${projectDocs}?category=fotografia&limit=100`,
      headers: as(P.contractor),
    });
    assert.equal(res.statusCode, 200);
    const doc = res.json().documents.find((d: { id: string }) => d.id === documentId);
    assert.equal(doc.current_version.id, v1);
  });

  it("pagina con cursor estable", async () => {
    await upload(
      P.contractor,
      projectDocs,
      { category: "reporte", title: "Reporte semanal" },
      {
        name: "reporte.pdf",
        content: tinyPdf("reporte"),
      },
    );
    const first = await app.inject({
      method: "GET",
      url: `${projectDocs}?limit=1`,
      headers: as(P.contractor),
    });
    const page1 = first.json();
    assert.equal(page1.documents.length, 1);
    assert.ok(page1.nextCursor);
    const second = await app.inject({
      method: "GET",
      url: `${projectDocs}?limit=1&cursor=${page1.nextCursor}`,
      headers: as(P.contractor),
    });
    assert.equal(second.statusCode, 200);
    assert.notEqual(second.json().documents[0].id, page1.documents[0].id);
    const bad = await app.inject({
      method: "GET",
      url: `${projectDocs}?cursor=no-es-un-cursor`,
      headers: as(P.contractor),
    });
    assert.equal(bad.statusCode, 400);
  });

  it("versión 2 como borrador y luego sometida (submit); 409 si se repite", async () => {
    const res = await upload(
      P.contractor,
      `/api/documents/${documentId}/versions`,
      { submit: "false" },
      { name: "avance-v2.pdf", content: tinyPdf("v2") },
    );
    assert.equal(res.statusCode, 201, res.body);
    v2 = res.json().version.id;
    assert.equal(res.json().version.version_number, 2);
    assert.equal(res.json().version.cde_state, "wip");

    const detail = await app.inject({
      method: "GET",
      url: `/api/documents/${documentId}`,
      headers: as(P.contractor),
    });
    assert.equal(detail.json().document.current_version_id, v2);
    assert.deepEqual(
      detail.json().versions.map((v: { version_number: number }) => v.version_number),
      [2, 1],
    );

    const submit = await app.inject({
      method: "POST",
      url: `/api/document-versions/${v2}/submit`,
      headers: as(P.contractor),
    });
    assert.equal(submit.statusCode, 200, submit.body);
    assert.equal(submit.json().version.cde_state, "shared");
    const again = await app.inject({
      method: "POST",
      url: `/api/document-versions/${v2}/submit`,
      headers: as(P.contractor),
    });
    assert.equal(again.statusCode, 409);
    const old = await app.inject({
      method: "POST",
      url: `/api/document-versions/${v1}/submit`,
      headers: as(P.contractor),
    });
    assert.equal(old.statusCode, 409, "una versión no vigente no se somete");
  });

  it("submit: 403 para quien no puede cargar y 404 si no ve la versión", async () => {
    const reviewer = await app.inject({
      method: "POST",
      url: `/api/document-versions/${v2}/submit`,
      headers: as(P.electrica),
    });
    assert.equal(reviewer.statusCode, 403);
    const owner = await app.inject({
      method: "POST",
      url: `/api/document-versions/${v2}/submit`,
      headers: as(P.owner),
    });
    assert.equal(owner.statusCode, 404);
  });

  it("el propietario no ve documentos no visibles para él (404, no 403)", async () => {
    for (const url of [
      `/api/documents/${documentId}`,
      `/api/document-versions/${v1}/file`,
      `/api/document-versions/${v1}/annotations`,
    ]) {
      const res = await app.inject({ method: "GET", url, headers: as(P.owner) });
      assert.equal(res.statusCode, 404, url);
    }
    const list = await app.inject({ method: "GET", url: projectDocs, headers: as(P.owner) });
    assert.equal(list.statusCode, 200);
    assert.ok(!list.json().documents.some((d: { id: string }) => d.id === documentId));
  });

  it("lo visible para el propietario se descarga cuando está publicado", async () => {
    const res = await upload(
      P.contractor,
      projectDocs,
      { category: "fotografia", title: "Fachada terminada", visibleToOwner: "true" },
      { name: "fachada.pdf", content: tinyPdf("fachada") },
    );
    const versionId = res.json().version.id;
    const download = () =>
      app.inject({
        method: "GET",
        url: `/api/document-versions/${versionId}/file`,
        headers: as(P.owner),
      });
    // [0011] Mientras no esté publicada, el propietario no ve la versión.
    assert.equal((await download()).statusCode, 404);
    const approved = await app.inject({
      method: "POST",
      url: `/api/projects/${DEMO_PROJECT}/reviews`,
      headers: as(P.admin),
      payload: { documentVersionId: versionId, stage: "inicio_obra", decision: "aprobado" },
    });
    assert.equal(approved.statusCode, 201, approved.body);
    const file = await download();
    assert.equal(file.statusCode, 200);
    assert.equal(file.headers["content-type"], "application/pdf");
  });

  it("404 en documentos y expedientes inexistentes; 400 con ids inválidos", async () => {
    const missingDoc = await app.inject({
      method: "GET",
      url: `/api/documents/${MISSING_ID}`,
      headers: as(P.admin),
    });
    assert.equal(missingDoc.statusCode, 404);
    const missingProject = await upload(
      P.admin,
      `/api/projects/${MISSING_ID}/documents`,
      { category: "otro", title: "X" },
      { name: "x.pdf", content: pdf },
    );
    assert.equal(missingProject.statusCode, 404);
    const badId = await app.inject({
      method: "GET",
      url: "/api/documents/no-es-uuid",
      headers: as(P.admin),
    });
    assert.equal(badId.statusCode, 400);
  });
});

describe("documentos: validación y limpieza del almacén", () => {
  let snapshot: string[];

  before(async () => {
    snapshot = await listFiles(storageDir);
  });

  async function assertStorageUnchanged() {
    assert.deepEqual(await listFiles(storageDir), snapshot, "no quedan archivos huérfanos");
  }

  it("400 por campos inválidos o sin archivo", async () => {
    const noTitle = await upload(
      P.contractor,
      projectDocs,
      { category: "fotografia" },
      {
        name: "a.pdf",
        content: pdf,
      },
    );
    assert.equal(noTitle.statusCode, 400);
    const badCategory = await upload(
      P.contractor,
      projectDocs,
      { category: "presupuesto", title: "Costos" },
      { name: "a.pdf", content: pdf },
    );
    assert.equal(badCategory.statusCode, 400);
    const noFile = await upload(P.contractor, projectDocs, { category: "fotografia", title: "X" });
    assert.equal(noFile.statusCode, 400);
    const json = await app.inject({
      method: "POST",
      url: projectDocs,
      payload: { category: "fotografia", title: "X" },
      headers: as(P.contractor),
    });
    assert.equal(json.statusCode, 400);
    await assertStorageUnchanged();
  });

  it("415 con tipo falso: contenido que no coincide con la extensión", async () => {
    const pngAsPdf = await upload(
      P.contractor,
      projectDocs,
      { category: "fotografia", title: "X" },
      {
        name: "foto.pdf",
        content: PNG_BYTES,
      },
    );
    assert.equal(pngAsPdf.statusCode, 415);
    const script = await upload(
      P.contractor,
      projectDocs,
      { category: "fotografia", title: "X" },
      {
        name: "plano.pdf",
        content: Buffer.from("<script>alert(1)</script>"),
      },
    );
    assert.equal(script.statusCode, 415);
    await assertStorageUnchanged();
  });

  it("413 si supera CDE_MAX_UPLOAD_MB", async () => {
    const big = Buffer.concat([tinyPdf(), Buffer.alloc(1024 * 1024 + 10, 0x20)]);
    const res = await upload(
      P.contractor,
      projectDocs,
      { category: "fotografia", title: "X" },
      {
        name: "grande.pdf",
        content: big,
      },
    );
    assert.equal(res.statusCode, 413);
    await assertStorageUnchanged();
  });

  it("403 si la BD rechaza la carga, y el archivo ya movido se borra", async () => {
    const owner = await upload(
      P.owner,
      projectDocs,
      { category: "fotografia", title: "Intento" },
      {
        name: "intento.pdf",
        content: pdf,
      },
    );
    assert.equal(owner.statusCode, 403);
    const governance = await upload(
      P.gobernanza,
      projectDocs,
      { category: "licencia", title: "X" },
      {
        name: "x.pdf",
        content: pdf,
      },
    );
    assert.equal(governance.statusCode, 403);
    await assertStorageUnchanged();
  });

  it("nueva versión de un documento inexistente: 404 sin dejar archivos", async () => {
    const res = await upload(
      P.contractor,
      `/api/documents/${MISSING_ID}/versions`,
      {},
      {
        name: "x.pdf",
        content: pdf,
      },
    );
    assert.equal(res.statusCode, 404);
    await assertStorageUnchanged();
  });
});

describe("descarga con Range", () => {
  let versionId: string;
  const content = tinyPdf("rango-0123456789");

  before(async () => {
    const res = await upload(
      P.contractor,
      projectDocs,
      { category: "reporte", title: "Rangos" },
      {
        name: "Informe técnico.pdf",
        content,
      },
    );
    versionId = res.json().version.id;
  });

  const get = (range?: string, query = "") =>
    app.inject({
      method: "GET",
      url: `/api/document-versions/${versionId}/file${query}`,
      headers: { ...as(P.contractor), ...(range ? { range } : {}) },
    });

  it("200 completo con cabeceras de descarga segura", async () => {
    const res = await get();
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.rawPayload, content);
    assert.equal(res.headers["accept-ranges"], "bytes");
    assert.equal(res.headers["content-length"], String(content.length));
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.match(
      String(res.headers["content-disposition"]),
      /^inline; filename="Informe_tecnico.pdf"; filename\*=UTF-8''Informe%20t%C3%A9cnico.pdf$/,
    );
    const download = await get(undefined, "?download=1");
    assert.match(String(download.headers["content-disposition"]), /^attachment;/);
  });

  it("206 con bytes=0-4, sufijo y rango abierto", async () => {
    const head = await get("bytes=0-4");
    assert.equal(head.statusCode, 206);
    assert.equal(head.body, "%PDF-");
    assert.equal(head.headers["content-range"], `bytes 0-4/${content.length}`);
    assert.equal(head.headers["content-length"], "5");

    const tail = await get("bytes=-6");
    assert.equal(tail.statusCode, 206);
    assert.deepEqual(tail.rawPayload, content.subarray(content.length - 6));

    const open = await get(`bytes=${content.length - 3}-`);
    assert.deepEqual(open.rawPayload, content.subarray(content.length - 3));
  });

  it("416 si el rango no cabe en el archivo", async () => {
    const res = await get(`bytes=${content.length + 10}-`);
    assert.equal(res.statusCode, 416);
    assert.equal(res.headers["content-range"], `bytes */${content.length}`);
  });

  it("404 para versiones inexistentes y 401 sin sesión", async () => {
    const missing = await app.inject({
      method: "GET",
      url: `/api/document-versions/${MISSING_ID}/file`,
      headers: as(P.admin),
    });
    assert.equal(missing.statusCode, 404);
    const anonymous = await app.inject({
      method: "GET",
      url: `/api/document-versions/${versionId}/file`,
    });
    assert.equal(anonymous.statusCode, 401);
  });
});
