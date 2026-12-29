// GET /api/projects/:id/stage-missing: qué impide cerrar la etapa actual (0012).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { P, openHarness, type Harness } from "./projects.harness.js";

const P2 = "b0000000-0000-4000-8000-000000000002";
let h: Harness;

before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

describe("GET /api/projects/:id/stage-missing", () => {
  it("lista lo que falta en planos técnicos de CDE-DEMO-002", async () => {
    const res = await h.call(P.review, "GET", `/api/projects/${P2}/stage-missing`);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.phase, "planos_tecnicos");
    assert.equal(res.body.complete, false);
    assert.ok((res.body.missing as string[]).length > 0);
  });

  it("401 sin sesión, 404 al propietario (no es información para él) y 400 con id inválido", async () => {
    assert.equal((await h.call(null, "GET", `/api/projects/${P2}/stage-missing`)).statusCode, 401);
    assert.equal(
      (await h.call(P.owner, "GET", `/api/projects/${P2}/stage-missing`)).statusCode,
      404,
    );
    assert.equal((await h.call(P.review, "GET", "/api/projects/x/stage-missing")).statusCode, 400);
  });
});
