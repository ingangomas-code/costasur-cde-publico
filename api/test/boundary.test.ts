// /api/projects/:id/limites y /api/limites/:id/* (R4.4).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { BoundaryStatus } from "@cde/shared";
import { P, openHarness, propertyIdOf, registerDoc, type Harness } from "./projects.harness.js";

const MENSURA = "a0000000-0000-4000-8000-00000000000c";
let h: Harness;
let project: string;

before(async () => {
  h = await openHarness();
  const created = await h.call(P.owner, "POST", "/api/projects", {
    propertyId: await propertyIdOf(h, "DEMO-LOTE-006"),
    title: "Terraza hacia el lindero",
    projectType: "obra_nueva",
    architectEmail: "architect.demo@costasur.com",
  });
  assert.equal(created.statusCode, 201, JSON.stringify(created.body));
  project = (created.body.project as { id: string }).id;
});
after(async () => {
  await h.close();
});

describe("validación de límites por la API", () => {
  it("los 4 pasos: pedir, confirmar el límite, someter, evaluar y confirmar por escrito", async () => {
    const url = `/api/projects/${project}/limites`;
    const initial = (await h.call(P.owner, "GET", url)).body as unknown as BoundaryStatus;
    assert.equal(initial.villa_point, false);
    assert.equal(initial.can.request, true);
    assert.equal((await h.call(P.legal, "POST", url, {})).statusCode, 403);

    const requested = await h.call(P.owner, "POST", url, { note: "Terraza posterior" });
    assert.equal(requested.statusCode, 201, JSON.stringify(requested.body));
    const id = (requested.body as unknown as BoundaryStatus).active!.id;
    assert.equal((await h.call(P.owner, "POST", url, {})).statusCode, 409, "una a la vez");

    const limit = `/api/limites/${id}/limite`;
    assert.equal((await h.call(MENSURA, "POST", limit, { kind: "otro" })).statusCode, 400);
    assert.equal((await h.call(P.owner, "POST", limit, { kind: "linderos" })).statusCode, 403);
    assert.equal(
      (await h.call(MENSURA, "POST", limit, { kind: "linderos" })).statusCode,
      409,
      "falta el levantamiento",
    );
    await registerDoc(h, MENSURA, project, "levantamiento_limites", "Levantamiento");
    const confirmed = await h.call(MENSURA, "POST", limit, { kind: "linderos" });
    assert.equal(confirmed.statusCode, 200, JSON.stringify(confirmed.body));

    // El propietario es quien tramita hasta que el arquitecto acepta: sube su plano.
    await registerDoc(h, P.owner, project, "levantamiento_limites", "Existente y propuesto");
    const proposal = `/api/limites/${id}/propuesta`;
    assert.equal((await h.call(P.owner, "POST", proposal, {})).statusCode, 400);
    const proposed = await h.call(P.owner, "POST", proposal, { outside: false });
    assert.equal(proposed.statusCode, 200, JSON.stringify(proposed.body));

    const evaluation = `/api/limites/${id}/evaluacion`;
    assert.equal(
      (await h.call(P.owner, "POST", evaluation, { decision: "procede" })).statusCode,
      403,
    );
    assert.equal(
      (await h.call(P.review, "POST", evaluation, { decision: "area_anexa", note: "Evaluar" }))
        .statusCode,
      409,
      "nada queda fuera",
    );
    const done = await h.call(P.review, "POST", evaluation, { decision: "procede" });
    assert.equal(done.statusCode, 200);
    const s = done.body as unknown as BoundaryStatus;
    assert.equal(s.confirmed, true);
    assert.equal(s.active, null);
    assert.match(s.history[0]!.confirmation_code!, /^VL-/);
  });

  it("área anexa y retiro: validación y permisos", async () => {
    const annex = "/api/limites/00000000-0000-4000-8000-0000000000ff/area-anexa";
    assert.equal(
      (await h.call(P.admin, "POST", annex, { decision: "tal vez", note: "x" })).statusCode,
      400,
    );
    assert.equal(
      (await h.call(P.admin, "POST", annex, { decision: "aprobada", areaM2: 10, note: "Procede" }))
        .statusCode,
      404,
    );
    const url = `/api/projects/${project}/limites`;
    const id = ((await h.call(P.owner, "POST", url, {})).body as unknown as BoundaryStatus).active!
      .id;
    const withdraw = `/api/limites/${id}/retirar`;
    assert.equal((await h.call(P.contractor, "POST", withdraw, {})).statusCode, 404);
    const res = await h.call(P.owner, "POST", withdraw, { note: "Error" });
    assert.equal(res.statusCode, 200);
    assert.equal((res.body as unknown as BoundaryStatus).active, null);
  });
});
