// La base trabaja en hora de Santo Domingo (migración 0061).
// Requiere: npm run db:reset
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

describe("zona horaria", () => {
  it("las sesiones de la API (cde_app) toman America/Santo_Domingo sin configurarla", async () => {
    const row = await tx.one(P.admin, "select current_setting('TimeZone') as tz");
    assert.equal(row.tz, "America/Santo_Domingo");
  });

  it("«hoy» es la fecha de Santo Domingo, no la de UTC", async () => {
    const row = await tx.one(
      P.admin,
      `select current_date = (now() at time zone 'America/Santo_Domingo')::date as local,
              to_char(now(), 'TZH') as offset_hours`,
    );
    assert.equal(row.local, true);
    assert.equal(row.offset_hours, "-04", "Santo Domingo no tiene horario de verano");
  });
});
