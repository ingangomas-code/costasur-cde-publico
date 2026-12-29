// /api/document-versions/:id/sellado y /api/verificar/:token: juego ejecutivo sellado (R2.5).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type { DocumentDetailResponse, SealVerification } from "@cde/shared";
import { PDFDocument } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { P, adminQuery, openHarness, type Harness } from "./projects.harness.js";

let h: Harness;
// CDE-DEMO-001 (obra activa): planos arquitectónicos aprobados, v1 en PDF.
const ARQ_V1 = "d0000000-0000-4000-8000-000000010101";

before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

async function download(user: string | null, versionId: string) {
  return h.app.inject({
    method: "GET",
    url: `/api/document-versions/${versionId}/sellado`,
    headers: user ? { "x-cde-user": user } : {},
  });
}

async function pdfText(bytes: Buffer): Promise<string[]> {
  const pdf = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const pages: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const content = await (await pdf.getPage(n)).getTextContent();
    pages.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" "));
  }
  await pdf.cleanup();
  return pages;
}

describe("descarga sellada", () => {
  let token = "";

  it("la ficha del documento dice si se puede sellar", async () => {
    const [doc] = await adminQuery<{ document_id: string }>(
      h,
      "select document_id from public.document_versions where id = $1",
      [ARQ_V1],
    );
    const detail = (await h.call(P.owner, "GET", `/api/documents/${doc!.document_id}`))
      .body as unknown as DocumentDetailResponse;
    assert.equal(detail.sealable, true);
  });

  it("cada página lleva el sello, la marca de simulación y el enlace de verificación", async () => {
    const res = await download(P.owner, ARQ_V1);
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.headers["content-type"], "application/pdf");
    assert.match(String(res.headers["content-disposition"]), /attachment; .*_sellado\.pdf/);
    const bytes = res.rawPayload;
    const original = await adminQuery<{ checksum_sha256: string }>(
      h,
      "select checksum_sha256 from public.document_versions where id = $1",
      [ARQ_V1],
    );
    assert.notEqual(createHash("sha256").update(bytes).digest("hex"), original[0]!.checksum_sha256);

    const pages = await pdfText(bytes);
    const doc = await PDFDocument.load(bytes);
    assert.equal(pages.length, doc.getPageCount());
    for (const text of pages) {
      assert.match(text, /PLANOS APROBADOS/);
      assert.match(text, /Dpto\. Planificación y Diseño/);
      assert.match(text, /SIMULACIÓN · NO VÁLIDO/);
      assert.match(text, /CDE-DEMO-001 · v1/);
    }
    const match = /\/verificar\/([0-9a-f]{32})/.exec(pages[0]!);
    assert.ok(match, "el pie lleva la URL de verificación");
    token = match[1]!;
  });

  it("la misma versión conserva su enlace de verificación", async () => {
    const again = await pdfText((await download(P.contractor, ARQ_V1)).rawPayload);
    assert.match(again[0]!, new RegExp(`/verificar/${token}`));
  });

  it("sin sesión 401; versión inexistente 404", async () => {
    assert.equal((await download(null, ARQ_V1)).statusCode, 401);
    assert.equal((await download(P.owner, "00000000-0000-4000-8000-0000000000ff")).statusCode, 404);
  });

  it("la verificación pública no necesita sesión ni trae datos personales", async () => {
    const res = await h.call(null, "GET", `/api/verificar/${token}`);
    assert.equal(res.statusCode, 200);
    const verification = res.body as unknown as SealVerification;
    assert.equal(verification.project_code, "CDE-DEMO-001");
    assert.equal(verification.is_current, true);
    assert.equal(verification.version_number, 1);
    assert.equal(verification.license?.status, "issued");
    assert.doesNotMatch(JSON.stringify(verification), /owner\.demo|@/);
    assert.equal((await h.call(null, "GET", `/api/verificar/${"0".repeat(32)}`)).statusCode, 404);
    assert.equal((await h.call(null, "GET", "/api/verificar/../../etc")).statusCode, 404);
  });
});
