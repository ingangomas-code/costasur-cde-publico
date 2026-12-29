// POST /api/projects/:id/desistir y una sola obra nueva abierta por solar (0078).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { P, openHarness, propertyIdOf, type Harness } from "./projects.harness.js";

let h: Harness;
let lot6: string;
before(async () => {
  h = await openHarness();
  lot6 = await propertyIdOf(h, "DEMO-LOTE-006");
});
after(async () => {
  await h.close();
});

const create = (title: string) =>
  h.call(P.owner, "POST", "/api/projects", {
    propertyId: lot6,
    title,
    projectType: "obra_nueva",
    architectEmail: "architect.demo@costasur.com",
  });

describe("desistir del trámite", () => {
  it("la segunda obra nueva responde 409; al desistir de la primera, se abre", async () => {
    const first = await create("Casa abierta por error");
    assert.equal(first.statusCode, 201);
    const id = (first.body.project as { id: string }).id;
    const second = await create("Casa correcta");
    assert.equal(second.statusCode, 409);
    assert.match(String(second.body.error), /ya tiene el expediente .* abierto/);

    const url = `/api/projects/${id}/desistir`;
    assert.equal((await h.call(null, "POST", url, { reason: "Error" })).statusCode, 401);
    assert.equal((await h.call(P.review, "POST", url, { reason: "No procede" })).statusCode, 403);
    assert.equal((await h.call(P.owner, "POST", url, { reason: "" })).statusCode, 400);
    assert.equal(
      (await h.call(P.owner, "POST", url, { reason: "La abrí por error" })).statusCode,
      200,
    );
    assert.equal((await create("Casa correcta")).statusCode, 201);
  });
});
