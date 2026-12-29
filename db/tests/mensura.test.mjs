// R3.2 · Mensura: puntos de control obligatorios (migración 0065).
// Requiere: npm run db:reset (CDE-DEMO-001 trae límites y zapata verificados y la excavación
// solicitada hace 20 días sin confirmar).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { DEMO_PROJECT, P, openTx } from "./works.helpers.mjs";

const MENSURA = "a0000000-0000-4000-8000-00000000000c";
let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

const STATUS = "select app.survey_status($1) as s";
const REQUEST = "select * from app.request_survey($1, $2, $3, $4)";
const SCHEDULE = "select * from app.schedule_survey($1, $2)";
const RESULT = "select * from app.record_survey_result($1, $2, $3)";
const ESCALATE = "select * from app.escalate_survey($1, $2)";
const PROCEED = "select * from app.authorize_survey_proceed($1, $2)";
const day = async (offset) =>
  (await tx.one(P.admin, "select (current_date + $1::integer)::text as d", [offset])).d;
const point = async (key, user = P.contractor) =>
  (await tx.one(user, STATUS, [DEMO_PROJECT])).s.points.find((p) => p.checkpoint_key === key);

describe("puntos de control de CDE-DEMO-001", () => {
  it("la lista unida (I9) más el acceso vehicular, con su estado", async () => {
    const { s } = await tx.one(P.owner, STATUS, [DEMO_PROJECT]);
    assert.deepEqual(
      s.points.map((p) => p.checkpoint_key),
      [
        "limites_npt",
        "zapata_cal",
        "excavacion_relleno",
        "losas",
        "techo",
        "niveles",
        "acceso_vehicular",
      ],
    );
    assert.equal(s.notice_days, 10);
    assert.deepEqual(
      s.points.slice(0, 4).map((p) => p.state),
      ["verificada", "verificada", "sin_confirmar", "pendiente"],
    );
    assert.equal(s.points[6].separate, true);
    assert.ok(s.points[2].request.business_days_left < 0, "la excavación está vencida");
    assert.equal(s.missing.length, 5);
  });
});

describe("solicitar", () => {
  it("solo el contratista (o Control); con datos y fecha futura", async () => {
    const soon = await day(3);
    for (const who of [P.owner, P.architect]) {
      await tx.expectError(
        who,
        REQUEST,
        [DEMO_PROJECT, "losas", soon, "Losa de entrepiso"],
        "42501",
      );
    }
    await tx.expectError(P.contractor, REQUEST, [DEMO_PROJECT, "otra", soon, "Algo"], "22023");
    await tx.expectError(P.contractor, REQUEST, [DEMO_PROJECT, "losas", soon, "  "], "CDE01");
    await tx.expectError(
      P.contractor,
      REQUEST,
      [DEMO_PROJECT, "losas", await day(0), "Losa"],
      "CDE01",
    );
    await tx.expectError(
      P.contractor,
      REQUEST,
      [DEMO_PROJECT, "limites_npt", soon, "Otra vez"],
      "CDE01",
    );
    await tx.expectError(
      P.contractor,
      REQUEST,
      [DEMO_PROJECT, "excavacion_relleno", soon, "Otra vez"],
      "CDE01",
    );
  });

  it("con menos de 10 días hábiles avisa y deja solicitar (G1)", async () => {
    const row = await tx.one(P.contractor, REQUEST, [
      DEMO_PROJECT,
      "losas",
      await day(3),
      "Encofrado de la losa de entrepiso listo.",
    ]);
    assert.equal(row.short_notice, true);
    assert.equal((await point("losas")).state, "solicitada");
    await tx.expectError(
      P.contractor,
      REQUEST,
      [DEMO_PROJECT, "losas", await day(30), "Dos"],
      "CDE01",
    );
    // Con antelación suficiente no hay aviso.
    const ok = await tx.one(P.contractor, REQUEST, [
      DEMO_PROJECT,
      "acceso_vehicular",
      await day(30),
      "Replanteo del acceso vehicular.",
    ]);
    assert.equal(ok.short_notice, false);
  });
});

describe("Mensura programa y registra el resultado", () => {
  it("programar crea la inspección y la actividad del calendario", async () => {
    const { request } = await point("losas");
    await tx.expectError(P.contractor, SCHEDULE, [request.id, await day(0)], "42501");
    await tx.expectError(P.control, SCHEDULE, [request.id, await day(0)], "42501");
    await tx.expectError(MENSURA, SCHEDULE, [request.id, await day(-1)], "CDE01");
    await tx.expectError(MENSURA, RESULT, [request.id, "conforme", null], "CDE01"); // sin programar
    const row = await tx.one(MENSURA, SCHEDULE, [request.id, await day(0)]);
    assert.equal(row.status, "programada");
    const inspection = await tx.one(
      P.admin,
      "select inspection_type, status, inspector_id from public.inspections where id = $1",
      [row.inspection_id],
    );
    assert.deepEqual(inspection, {
      inspection_type: "topografica",
      status: "scheduled",
      inspector_id: MENSURA,
    });
    const people = await tx.one(
      P.admin,
      "select array_agg(user_id::text order by user_id) as ids from public.calendar_activity_participants where activity_id = $1",
      [row.activity_id],
    );
    assert.deepEqual(people.ids, [P.contractor, MENSURA].sort());
  });

  it("no conforme exige observaciones; el contratista corrige y vuelve a solicitar", async () => {
    const { request } = await point("losas");
    await tx.expectError(MENSURA, RESULT, [request.id, "no_conforme", " "], "CDE01");
    await tx.expectError(MENSURA, RESULT, [request.id, "regular", null], "22023");
    const row = await tx.one(MENSURA, RESULT, [
      request.id,
      "no_conforme",
      "Acero sin recubrimiento.",
    ]);
    assert.equal(row.result, "no_conforme");
    assert.equal((await point("losas")).state, "no_conforme");
    const inspection = await tx.one(
      P.admin,
      "select status from public.inspections where id = $1",
      [row.inspection_id],
    );
    assert.equal(inspection.status, "completed");
    const again = await tx.one(P.contractor, REQUEST, [
      DEMO_PROJECT,
      "losas",
      await day(20),
      "Recubrimiento corregido.",
    ]);
    assert.equal(again.status, "solicitada");
  });

  it("no se registra el resultado antes de la fecha programada", async () => {
    const { request } = await point("acceso_vehicular");
    await tx.as(MENSURA, SCHEDULE, [request.id, await day(5)]);
    await tx.expectError(MENSURA, RESULT, [request.id, "conforme", null], "CDE01");
  });
});

describe("sin confirmación en 10 días hábiles: escalado y autorización para proceder", () => {
  it("dentro del plazo no se escala", async () => {
    const { request } = await point("losas");
    await tx.expectError(P.contractor, ESCALATE, [request.id, null], "CDE01");
  });

  it("el contratista escala y Control de Obras autoriza con condiciones", async () => {
    const { request } = await point("excavacion_relleno");
    await tx.expectError(P.control, PROCEED, [request.id, "Proceder"], "CDE01"); // sin escalar
    await tx.expectError(P.owner, ESCALATE, [request.id, null], "42501");
    await tx.as(P.contractor, ESCALATE, [request.id, "Sin respuesta de Mensura."]);
    assert.equal((await point("excavacion_relleno")).state, "escalada");
    await tx.expectError(P.contractor, PROCEED, [request.id, "Yo mismo"], "42501");
    await tx.expectError(P.control, PROCEED, [request.id, " "], "CDE01");
    const row = await tx.one(P.control, PROCEED, [
      request.id,
      "Proceder con fotos del relleno; Mensura verifica en la próxima visita.",
    ]);
    assert.equal(row.status, "autorizada");
    const { s } = await tx.one(P.owner, STATUS, [DEMO_PROJECT]);
    assert.equal(s.points[2].state, "autorizada");
    assert.ok(!s.missing.some((m) => m.includes("excavaciones")));
  });
});

describe("agenda de Mensura (U6)", () => {
  it("Mensura y Control ven las solicitudes abiertas con su plazo; el propietario no", async () => {
    const mine = await tx.as(MENSURA, "select * from app.survey_agenda() where project_id = $1", [
      DEMO_PROJECT,
    ]);
    assert.ok(mine.rows.length >= 1);
    const open = ["solicitada", "sin_confirmar", "escalada", "programada"];
    assert.ok(mine.rows.every((r) => open.includes(r.state)));
    const all = await tx.as(MENSURA, "select * from app.survey_agenda()");
    assert.ok(
      all.rows.some((r) => r.state === "sin_confirmar"),
      "hay casos vencidos en el seed",
    );
    const owner = await tx.as(P.owner, "select * from app.survey_agenda()");
    assert.equal(owner.rows.length, 0);
  });
});
