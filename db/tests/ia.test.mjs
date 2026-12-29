// R5 · Asistentes de IA (migración 0074): uso registrado, revisión asistida solo de Arquitectura y
// borradores del propietario que nadie más ve. Requiere: npm run db:reset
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

const LOT = "select id from public.properties where property_code = 'DEMO-LOTE-006'";

describe("asistentes de IA (R5)", () => {
  it("borradores: solo el propietario los crea y los ve; nunca sobre una propiedad ajena", async () => {
    const lot = (await tx.one(P.owner, LOT)).id;
    const SAVE = "select * from app.save_owner_draft($1, $2, $3, $4)";
    await tx.expectError(P.architect, SAVE, [lot, "paisajismo", "Jardín", null], "42501");
    await tx.expectError(P.owner, SAVE, [lot, "piscina", "Jardín", null], "22023");
    const ajena = (
      await tx.one(
        P.admin,
        "select id from public.properties where owner_user_id is distinct from $1 limit 1",
        [P.owner],
      )
    ).id;
    await tx.expectError(P.owner, SAVE, [ajena, "paisajismo", "Ajena", null], "42501");
    const draft = await tx.one(P.owner, SAVE, [lot, "paisajismo", "Jardín frontal", "Palmas"]);
    for (const user of [P.admin, P.gobernanza, P.review, P.control]) {
      const { n } = await tx.one(
        user,
        "select count(*)::int as n from public.ai_owner_drafts where id = $1",
        [draft.id],
      );
      assert.equal(n, 0, `${user} no ve el borrador`);
    }
    await tx.expectError(P.admin, "select * from app.discard_owner_draft($1)", [draft.id], "CDE04");
    const discarded = await tx.one(P.owner, "select * from app.discard_owner_draft($1)", [
      draft.id,
    ]);
    assert.equal(discarded.status, "descartado");
  });

  it("revisión asistida: la guarda Arquitectura del expediente; el propietario no la lee", async () => {
    const SAVE =
      "select * from app.save_ai_takeoff_review($1, 'claude-opus-5-5', 'Resumen', '[]'::jsonb)";
    await tx.expectError(P.owner, SAVE, [DEMO_PROJECT], "42501");
    const row = await tx.one(P.review, SAVE, [DEMO_PROJECT]);
    const owner = await tx.one(
      P.owner,
      "select count(*)::int as n from public.ai_takeoff_reviews where id = $1",
      [row.id],
    );
    assert.equal(owner.n, 0);
    const gov = await tx.one(
      P.gobernanza,
      "select count(*)::int as n from public.ai_takeoff_reviews where id = $1",
      [row.id],
    );
    assert.equal(gov.n, 1);
  });

  it("uso: cada quien ve el suyo; el gasto del día suma todo el CDE", async () => {
    const RECORD =
      "select app.record_ai_usage('asistente_propietario', null, 'claude-opus-5-5', 1000, 200, 0, 0, 0.008, 'end_turn')";
    await tx.as(P.owner, RECORD);
    await tx.as(P.review, RECORD);
    const mine = await tx.one(P.owner, "select count(*)::int as n from public.ai_usage");
    assert.equal(mine.n, 1);
    const { u } = await tx.one(P.owner, "select app.ai_usage_today() as u");
    assert.ok(Number(u.spent_usd) >= 0.016);
    assert.equal(Number(u.my_calls), 1);
  });
});
