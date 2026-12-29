// «Para cerrar la etapa» sin duplicados (migración 0077). Requiere: npm run db:reset.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { P, openTx } from "./works.helpers.mjs";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

describe("lista «Para cerrar» (0077)", () => {
  it("cada documento sale una vez, con el departamento que lo revisa", async () => {
    const { m } = await tx.one(
      P.review,
      "select app.stage_missing(id) as m from public.projects where project_code = 'CDE-DEMO-002'",
    );
    assert.ok(m.length > 0);
    const titles = m.map((item) => item.split(":")[0]);
    assert.equal(new Set(titles).size, titles.length, `duplicados: ${m.join(" | ")}`);
    assert.ok(
      m.some((item) => /Plano eléctrico.*pendiente de revisión de Electricidad/.test(item)),
    );
    assert.ok(!m.some((item) => item.startsWith("Falta documento publicado")), m.join(" | "));
  });
});
