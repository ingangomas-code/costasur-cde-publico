// Solicitar la intervención de Gobernanza en un expediente (migración 0080).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { DEMO_PROJECT, P, openTx } from "./works.helpers.mjs";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

const CREATE =
  "select * from app.create_governance_request('intervention', null, null, null, null, null, null, $1, $2)";
const RESOLVE = "select * from app.resolve_governance_request($1, $2, $3)";

describe("intervención de Gobernanza (0080)", () => {
  it("la pide el personal con motivo; las personas externas no", async () => {
    const motivo = "Conflicto entre Arquitectura y Control sobre el retiro lateral";
    for (const user of [P.owner, P.contractor]) {
      await tx.expectError(user, CREATE, [DEMO_PROJECT, motivo], "42501");
    }
    await tx.expectError(P.control, CREATE, [DEMO_PROJECT, "corto"], "CDE01");
    const row = await tx.one(P.control, CREATE, [DEMO_PROJECT, motivo]);
    assert.equal(row.request_type, "intervention");
    await tx.expectError(P.control, CREATE, [DEMO_PROJECT, motivo], "CDE01"); // ya abierta
    const notice = await tx.one(
      P.gobernanza,
      "select body from public.notifications where notification_type = 'governance_request' order by created_at desc limit 1",
    );
    assert.match(notice.body, /^CDE-DEMO-001: piden la intervención de Gobernanza/);

    const done = await tx.one(P.gobernanza, RESOLVE, [row.id, "approved", "Se citó a ambos"]);
    assert.equal(done.status, "approved");
    const project = await tx.one(P.admin, "select phase from public.projects where id = $1", [
      DEMO_PROJECT,
    ]);
    assert.equal(project.phase, "obra_activa", "atenderla no cambia el expediente");
  });
});
