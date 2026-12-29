// Correcciones de las pruebas manuales del 22/11/2026 (migración 0072).
// Requiere: npm run db:reset. Va en serie (db/scripts/test-db.mjs): usa CDE-DEMO-001.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { DEMO_PROJECT, P, openTx } from "./works.helpers.mjs";

const MENSURA = "a0000000-0000-4000-8000-00000000000c";
const ARQ_DOC = "c0000000-0000-4000-8000-000000000101";
const ARQ_V1 = "d0000000-0000-4000-8000-000000010101";
const REQUEST = "select * from app.request_survey($1, $2, $3, $4)";
const SCHEDULE = "select * from app.schedule_survey($1, $2)";
const RESCHEDULE = "select * from app.reschedule_survey($1, $2, $3)";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

const day = async (offset) =>
  (await tx.one(P.admin, "select (current_date + $1::int)::text as d", [offset])).d;

describe("A3 · rechazar una modificación no deja a la obra sin planos", () => {
  it("la versión devuelta queda en el historial y vuelve la aprobada", async () => {
    const mod = await tx.one(P.architect, "select * from app.open_modification($1, $2)", [
      DEMO_PROJECT,
      "Ampliar la terraza",
    ]);
    const v2 = randomUUID();
    await tx.as(
      P.architect,
      "select app.add_document_version($1, $2, 'v2.pdf', 'application/pdf', 10, $3, $4, true)",
      [ARQ_DOC, v2, "e".repeat(64), `${DEMO_PROJECT}/${ARQ_DOC}/${v2}_v2.pdf`],
    );
    await tx.as(P.review, "select * from app.reject_modification($1, $2)", [mod.id, "No procede"]);
    const doc = await tx.one(
      P.admin,
      "select current_version_id, cde_state from public.documents where id = $1",
      [ARQ_DOC],
    );
    assert.equal(doc.current_version_id, ARQ_V1);
    assert.equal(doc.cde_state, "published");
    const returned = await tx.one(
      P.admin,
      "select cde_state, rejection_reason from public.document_versions where id = $1",
      [v2],
    );
    assert.equal(returned.cde_state, "wip");
    assert.equal(returned.rejection_reason, "No procede");
    const seen = await tx.one(
      P.contractor,
      "select count(*)::int as n from public.documents where id = $1",
      [ARQ_DOC],
    );
    assert.equal(seen.n, 1, "el contratista sigue viendo los planos aprobados");
  });
});

describe("A1 · A2 · A6 · Mensura en cierre, reprogramación y avisos llanos", () => {
  let requestId;

  it("con el cierre pedido, se sigue pidiendo Mensura; el aviso no habla de avance", async () => {
    await tx.as(P.contractor, "select * from app.request_closure($1)", [DEMO_PROJECT]);
    const note = await tx.one(
      P.owner,
      `select body from public.notifications
        where project_id = $1 and notification_type = 'project_status_update'
        order by created_at desc limit 1`,
      [DEMO_PROJECT],
    );
    assert.match(note.body, /Cierre · obra terminada\.$/);
    assert.doesNotMatch(note.body, /avance|cierre,|finalizada/);

    const soon = await day(2);
    const row = await tx.one(P.contractor, REQUEST, [
      DEMO_PROJECT,
      "losas",
      soon,
      "Vaciado de losas",
    ]);
    requestId = row.id;
    assert.ok(row.response_due <= row.requested_for, "Mensura responde como tarde el día pedido");
  });

  it("Mensura reprograma una inspección programada (no el contratista, no la misma fecha)", async () => {
    const first = await day(3);
    const second = await day(5);
    await tx.as(MENSURA, SCHEDULE, [requestId, first]);
    await tx.expectError(P.contractor, RESCHEDULE, [requestId, second, null], "42501");
    await tx.expectError(MENSURA, RESCHEDULE, [requestId, first, null], "CDE01");
    await tx.expectError(MENSURA, RESCHEDULE, [requestId, await day(-1), null], "CDE01");
    const moved = await tx.one(MENSURA, RESCHEDULE, [requestId, second, "Lluvia"]);
    assert.equal(
      (await tx.one(P.admin, "select $1::date::text as d", [moved.scheduled_on])).d,
      second,
    );
    const activity = await tx.one(
      P.admin,
      "select starts_at::date::text as d from public.calendar_activities where id = $1",
      [moved.activity_id],
    );
    assert.equal(activity.d, second, "el calendario se mueve con la inspección");
    const { s } = await tx.one(P.contractor, "select app.survey_status($1) as s", [DEMO_PROJECT]);
    const losas = s.points.find((p) => p.checkpoint_key === "losas");
    assert.equal(
      losas.request.extraordinary,
      true,
      "después de lo pedido y del plazo de respuesta",
    );
  });

  it("la licencia avisa con su estado en español", async () => {
    const { n } = await tx.one(
      P.owner,
      `select count(*)::int as n from public.notifications
        where notification_type = 'license_update' and body ~ 'issued|expired|draft'`,
    );
    assert.equal(n, 0);
  });
});
