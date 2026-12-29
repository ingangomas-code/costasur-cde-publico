// Documentación de Costasur en el visor (0090): app.costasur_issuer dice qué área emitió un
// documento, y nada si lo registró quien tramita, el propietario o el contratista.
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

const issuer = async (asUser, userId) =>
  (await tx.one(asUser, "select app.costasur_issuer($1) as i", [userId])).i;

describe("0090 · área de Costasur que emite", () => {
  it("nombra el departamento o el área de Costasur", async () => {
    assert.equal(await issuer(P.owner, P.control), "Control de Obras");
    assert.equal(await issuer(P.owner, P.electrica), "Electricidad");
    assert.equal(await issuer(P.owner, P.admin), "Administración General");
  });

  it("nada para quien no es de Costasur", async () => {
    assert.equal(await issuer(P.owner, P.architect), null);
    assert.equal(await issuer(P.owner, P.owner), null);
    assert.equal(await issuer(P.owner, P.contractor), null);
  });
});
