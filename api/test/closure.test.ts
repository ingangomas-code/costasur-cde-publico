// /api/projects/:id/cierre (R4.1).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { ClosureStatus } from "@cde/shared";
import { DEMO_PROJECT, P, openHarness, registerDoc, type Harness } from "./projects.harness.js";

const URL = `/api/projects/${DEMO_PROJECT}/cierre`;
let h: Harness;

before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

describe("cierre de obra por la API", () => {
  it("pedir el cierre, registrar escombros y ver lo que falta", async () => {
    const initial = (await h.call(P.owner, "GET", URL)).body as unknown as ClosureStatus;
    assert.equal(initial.phase, "obra_activa");
    assert.deepEqual(initial.missing, []);
    assert.equal((await h.call(P.legal, "POST", URL)).statusCode, 403);
    const requested = await h.call(P.contractor, "POST", URL);
    assert.equal(requested.statusCode, 201);
    const s = requested.body as unknown as ClosureStatus;
    assert.equal(s.phase, "cierre");
    assert.ok(s.missing.includes("Acta de terminación"));
    assert.ok(
      s.missing.some((m) => m.startsWith("Mensura:")),
      "DEMO-001 tiene Mensura pendiente",
    );

    await registerDoc(h, P.contractor, DEMO_PROJECT, "acta_terminacion", "Acta");
    const debris = `${URL}/escombros`;
    assert.equal((await h.call(P.control, "POST", debris, { on: "x" })).statusCode, 400);
    assert.equal(
      (await h.call(P.contractor, "POST", debris, { on: "2026-01-10" })).statusCode,
      403,
    );
    const checked = await h.call(P.control, "POST", debris, { on: "2026-01-10", note: "Limpio" });
    assert.equal(checked.statusCode, 200);
    const after = checked.body as unknown as ClosureStatus;
    assert.equal(after.debris_checked_on, "2026-01-10");
    assert.ok(!after.missing.includes("Acta de terminación"));

    const close = await h.call(P.control, "POST", `${URL}/cerrar`, { note: "Intento" });
    assert.equal(close.statusCode, 409, "falta Mensura y los as built");
    assert.equal((await h.call(P.contractor, "POST", `${URL}/cerrar`, {})).statusCode, 403);
  });
});
