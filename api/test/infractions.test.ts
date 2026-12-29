// /api/projects/:id/sanciones y /api/sanciones/:id/saldar (R3.5).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { EnforcementAction, InfractionsResponse } from "@cde/shared";
import { DEMO_PROJECT, P, openHarness, type Harness } from "./projects.harness.js";

const URL = `/api/projects/${DEMO_PROJECT}/sanciones`;
let h: Harness;

before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

describe("sanciones con catálogo por la API", () => {
  it("el catálogo trae las notas del CDE", async () => {
    const res = (await h.call(P.control, "GET", "/api/kb/infracciones"))
      .body as unknown as InfractionsResponse;
    assert.equal(res.infractions.length, 38);
    assert.match(res.infractions.find((i) => i.code === "M-9.3-17")!.cde_note ?? "", /sábados/);
    assert.equal(res.rules.reincidencia_factor, 2);
  });

  it("registrar, reincidir, ver en el expediente y saldar", async () => {
    const body = { code: "M-9.3-24", recipientId: P.contractor, note: "Escombros en la vía" };
    assert.equal((await h.call(P.control, "POST", URL, { ...body, code: "X" })).statusCode, 400);
    assert.equal((await h.call(P.owner, "POST", URL, body)).statusCode, 403);
    const first = await h.call(P.control, "POST", URL, body);
    assert.equal(first.statusCode, 201);
    const action = first.body.action as unknown as EnforcementAction;
    assert.equal(action.infraction_code, "M-9.3-24");
    assert.equal(Number(action.reference_amount_usd), 1000);
    assert.equal(action.settlement, "pendiente");
    const again = (await h.call(P.control, "POST", URL, body)).body
      .action as unknown as EnforcementAction;
    assert.equal(again.occurrence, 2);
    assert.equal(Number(again.reference_amount_usd), 2000);

    const list = (
      await h.call(P.control, "GET", `/api/projects/${DEMO_PROJECT}/enforcement-actions`)
    ).body.actions as unknown as EnforcementAction[];
    assert.ok(list.some((a) => a.id === action.id && a.payment_due));

    const settle = `/api/sanciones/${action.id}/saldar`;
    assert.equal((await h.call(P.contractor, "POST", settle, {})).statusCode, 403);
    const paid = await h.call(P.control, "POST", settle, { note: "Recibo 0042" });
    assert.equal(paid.statusCode, 200);
    assert.equal((paid.body.action as { settlement: string }).settlement, "saldada");
    assert.equal((await h.call(P.control, "POST", settle, {})).statusCode, 409);
  });
});
