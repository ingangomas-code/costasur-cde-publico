// /api/projects/:id/areas-ejecutivas y /permisos: Fase 2 (R2.4, migración 0062).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { ExecutiveAreasResponse, ProjectPermitsResponse } from "@cde/shared";
import { P, openHarness, registerDoc, type Harness } from "./projects.harness.js";

let h: Harness;
// CDE-DEMO-002: planos técnicos, con programa de áreas ya declarado en el seed.
const P2 = "b0000000-0000-4000-8000-000000000002";

before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

describe("programa de áreas del proyecto ejecutivo", () => {
  it("se lee con umbral y base; sin formulario digital no hay comparación", async () => {
    const res = (await h.call(P.owner, "GET", `/api/projects/${P2}/areas-ejecutivas`))
      .body as unknown as ExecutiveAreasResponse;
    assert.equal(res.thresholdPct, 10);
    assert.equal(res.baseline, null);
    assert.equal(res.declared?.accepted, true);
    assert.equal(res.declared?.huella_m2, 610);
    assert.equal(res.declared?.variation_pct, null);
  });

  it("solo quien tramita declara (403); áreas no positivas, 400", async () => {
    const url = `/api/projects/${P2}/areas-ejecutivas`;
    const input = { huella_m2: 600, construccion_total_m2: 850 };
    assert.equal((await h.call(P.owner, "POST", url, input)).statusCode, 403);
    assert.equal(
      (await h.call(P.architect, "POST", url, { ...input, huella_m2: 0 })).statusCode,
      400,
    );
    const ok = await h.call(P.architect, "POST", url, input);
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.body.phase, "planos_tecnicos");
  });
});

describe("permisos de instituciones", () => {
  it("el propietario presenta con constancia y marca lo que no aplica; los demás solo ven", async () => {
    const url = `/api/projects/${P2}/permisos`;
    const before = (await h.call(P.review, "GET", url)).body as unknown as ProjectPermitsResponse;
    assert.deepEqual(
      before.permits.map((p) => p.permit_key),
      ["mivhed", "ayuntamiento", "medio_ambiente"],
    );
    const doc = await registerDoc(h, P.owner, P2, "permiso_institucional", "Licencia MIVHED");
    assert.equal(
      (
        await h.call(P.owner, "PATCH", `${url}/mivhed`, {
          status: "presentado",
          documentId: doc.documentId,
        })
      ).statusCode,
      200,
    );
    assert.equal(
      (
        await h.call(P.architect, "PATCH", `${url}/ayuntamiento`, {
          status: "no_aplica",
          note: "No",
        })
      ).statusCode,
      403,
    );
    assert.equal(
      (await h.call(P.owner, "PATCH", `${url}/medio_ambiente`, { status: "no_aplica" })).statusCode,
      409,
      "sin motivo",
    );
    assert.equal(
      (await h.call(P.owner, "PATCH", `${url}/Inventado`, { status: "no_aplica" })).statusCode,
      400,
    );
    const after = (await h.call(P.owner, "GET", url)).body as unknown as ProjectPermitsResponse;
    assert.equal(after.permits[0]?.status, "presentado");
    assert.equal(after.permits[0]?.document_title, "Licencia MIVHED");
  });
});
