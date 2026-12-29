// R2.5 · Juego ejecutivo sellado con QR (migración 0063).
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { DEMO_PROJECT, MISSING, P, openTx } from "./works.helpers.mjs";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

// CDE-DEMO-001 (obra activa): planos arquitectónicos aprobados, v1 vigente en PDF.
const ARQ_V1 = "d0000000-0000-4000-8000-000000010101";
// CDE-DEMO-002 (planos técnicos): estructurales publicados, todavía sin aprobar el juego.
const P2_ESTRUCTURAL = "c0000000-0000-4000-8000-000000000211";
const SEAL = "select * from app.seal_document_version($1)";
const VERIFY = "select app.verify_seal($1) as v";

describe("qué se sella", () => {
  it("el plano vigente y publicado del juego ejecutivo, con los planos técnicos aprobados", async () => {
    const can = await tx.one(P.owner, "select app.can_seal_version($1) as ok", [ARQ_V1]);
    assert.equal(can.ok, true);
    const version = await tx.one(
      P.review,
      "select current_version_id as id from public.documents where id = $1",
      [P2_ESTRUCTURAL],
    );
    const before = await tx.one(P.review, "select app.can_seal_version($1) as ok", [version.id]);
    assert.equal(before.ok, false, "en planos técnicos todavía no hay juego aprobado");
    await tx.expectError(P.review, SEAL, [version.id], "CDE01");
  });

  it("documentos que no son planos del juego no se sellan", async () => {
    const other = await tx.one(
      P.admin,
      `select v.id from public.documents d join public.document_versions v on v.id = d.current_version_id
        where d.project_id = $1 and d.category not in ('arquitectonico', 'estructural', 'electrico', 'hidrosanitario',
          'climatizacion', 'paisajismo', 'memoria_descriptiva') limit 1`,
      [DEMO_PROJECT],
    );
    assert.ok(other, "DEMO-001 tiene documentos fuera del juego ejecutivo");
    await tx.expectError(P.admin, SEAL, [other.id], "CDE01");
  });

  it("sin sesión no se sella; una versión inexistente es 404", async () => {
    await tx.expectError(null, SEAL, [ARQ_V1], "42501");
    await tx.expectError(P.owner, SEAL, [MISSING], "CDE04");
  });
});

describe("sello y verificación pública", () => {
  let token;

  it("sellar da un token aleatorio y estable; el evento queda una sola vez", async () => {
    const first = await tx.one(P.owner, SEAL, [ARQ_V1]);
    assert.match(first.token, /^[0-9a-f]{32}$/);
    assert.equal(first.project_code, "CDE-DEMO-001");
    assert.equal(first.version_number, 1);
    const again = await tx.one(P.contractor, SEAL, [ARQ_V1]);
    assert.equal(again.token, first.token, "la misma versión conserva su sello");
    const events = await tx.one(
      P.admin,
      "select count(*)::int as n from public.workflow_events where project_id = $1 and event_type = 'version_sealed'",
      [DEMO_PROJECT],
    );
    assert.equal(events.n, 1);
    token = first.token;
  });

  it("la verificación funciona sin sesión y no trae datos personales", async () => {
    const { v } = await tx.one(null, VERIFY, [token]);
    assert.deepEqual(Object.keys(v).sort(), [
      "category",
      "checksum_sha256",
      "current_version_number",
      "document_title",
      "is_current",
      "license",
      "phase",
      "project_code",
      "project_type",
      "property_code",
      "sealed_at",
      "sector",
      "version_number",
    ]);
    assert.equal(v.project_code, "CDE-DEMO-001");
    assert.equal(v.is_current, true);
    assert.equal(v.current_version_number, 1);
    assert.match(v.checksum_sha256, /^[0-9a-f]{64}$/);
    assert.equal(v.license.license_number, "COSTASUR-LIC-0001");
    assert.equal(v.license.status, "issued");
    const owner = await tx.one(
      P.owner,
      "select email, display_name from public.profiles where id = $1",
      [P.owner],
    );
    const text = JSON.stringify(v);
    assert.ok(!text.includes(owner.email) && !text.includes(owner.display_name));
  });

  it("una licencia emitida con la fecha pasada se ve vencida", async () => {
    await tx.as(
      P.control,
      "select app.update_license(id, null, (current_date - 1), null) from public.licenses where license_number = 'COSTASUR-LIC-0001'",
    );
    const { v } = await tx.one(null, VERIFY, [token]);
    assert.equal(v.license.status, "expired");
  });

  it("un token que no existe no devuelve nada", async () => {
    const { v } = await tx.one(null, VERIFY, ["0".repeat(32)]);
    assert.equal(v, null);
  });
});
