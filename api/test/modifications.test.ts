// /api/projects/:id/modificaciones y /tramite-mayor (R3.4).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type { ModificationState } from "@cde/shared";
import {
  DEMO_PROJECT,
  P,
  openHarness,
  uploadCompanionDwg,
  type Harness,
} from "./projects.harness.js";

const URL = `/api/projects/${DEMO_PROJECT}/modificaciones`;
const ARQ_DOC = "c0000000-0000-4000-8000-000000000101";
let h: Harness;

before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

describe("modificaciones por la API", () => {
  it("pedir, cargar, revisar en «modificacion» y cerrar", async () => {
    const initial = (await h.call(P.owner, "GET", URL)).body as unknown as ModificationState;
    assert.equal(initial.can_modify, true);
    assert.equal((await h.call(P.architect, "POST", URL, {})).statusCode, 400);
    assert.equal((await h.call(P.legal, "POST", URL, { reason: "Cambio" })).statusCode, 403);
    const opened = await h.call(P.architect, "POST", URL, { reason: "Ampliar la terraza" });
    assert.equal(opened.statusCode, 201);
    assert.equal((await h.call(P.owner, "POST", URL, { reason: "Otra" })).statusCode, 409);

    const versionId = randomUUID();
    await h.db.query("select set_config('app.user_id', $1, true)", [P.architect]);
    await h.db.query(
      "select app.add_document_version($1, $2, 'v2.pdf', 'application/pdf', 10, $3, $4, true)",
      [ARQ_DOC, versionId, "f".repeat(64), `${DEMO_PROJECT}/${ARQ_DOC}/${versionId}_v2.pdf`],
    );
    const loaded = (await h.call(P.architect, "GET", URL)).body as unknown as ModificationState;
    assert.equal(loaded.open?.documents.length, 1);
    // [0087] Se sella el PDF con el DWG de su hoja al día: el arquitecto lo carga.
    await uploadCompanionDwg(h, P.architect, DEMO_PROJECT, ARQ_DOC);

    const review = await h.call(P.review, "POST", `/api/projects/${DEMO_PROJECT}/reviews`, {
      documentVersionId: versionId,
      stage: "modificacion",
      decision: "aprobado",
      comment: "Conforme",
    });
    assert.equal(review.statusCode, 201, JSON.stringify(review.body));
    const closed = (await h.call(P.architect, "GET", URL)).body as unknown as ModificationState;
    assert.equal(closed.open, null);
    assert.equal(closed.history[0]?.status, "aprobada");
  });

  it("rechazar exige motivo y es de Arquitectura; retirar, de quien la pidió", async () => {
    const opened = (await h.call(P.architect, "POST", URL, { reason: "Muro perimetral" }))
      .body as unknown as ModificationState;
    const id = opened.open!.id;
    const reject = `/api/modificaciones/${id}/rechazar`;
    assert.equal((await h.call(P.review, "POST", reject, {})).statusCode, 400);
    assert.equal((await h.call(P.architect, "POST", reject, { note: "No" })).statusCode, 403);
    const withdraw = `/api/modificaciones/${id}/retirar`;
    assert.equal((await h.call(P.contractor, "POST", withdraw)).statusCode, 403);
    assert.equal((await h.call(P.architect, "POST", withdraw)).statusCode, 200);
  });

  it("tramite-mayor: tipo válido (400) y solo desde un mantenimiento (409)", async () => {
    const url = `/api/projects/${DEMO_PROJECT}/tramite-mayor`;
    const bad = await h.call(P.owner, "POST", url, { projectType: "obra_menor", reason: "x" });
    assert.equal(bad.statusCode, 400);
    const notMaintenance = await h.call(P.owner, "POST", url, {
      projectType: "anexo",
      reason: "Ampliar",
    });
    assert.equal(notMaintenance.statusCode, 409);
  });
});
