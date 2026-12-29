// R3.3 · Vigencia de la licencia, prórroga y propuestas solar → villa (migración 0066).
// Requiere: npm run db:reset. Va en serie (db/scripts/test-db.mjs): cambia la licencia de
// CDE-DEMO-001, que otras pruebas también leen.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { URL_OWNER, as, connect } from "./lib/session.mjs";
import { DEMO_PROJECT, P, openTx, registerDoc } from "./works.helpers.mjs";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

const STATUS = "select app.license_status($1) as s";
const CHECKS = "select app.run_daily_checks() as r";
const REQUEST = "select * from app.request_license_extension($1, $2, $3, $4)";
const DECIDE = "select * from app.decide_license_extension($1, $2, $3)";
const LICENSE = "(select id from public.licenses where license_number = 'COSTASUR-LIC-0001')";
const setExpiry = (days) =>
  tx.as(
    P.control,
    `select app.update_license(${LICENSE}, null, (current_date + $1::integer), null)`,
    [days],
  );
const day = async (offset) =>
  (await tx.one(P.admin, "select (current_date + $1::integer)::text as d", [offset])).d;
/** Avisos de un tipo que ve cada persona (RLS: cada quien solo ve los suyos). */
const notices = async (type) => {
  const count = async (user) =>
    (
      await tx.one(
        user,
        "select count(*)::int as n from public.notifications where project_id = $1 and notification_type = $2",
        [DEMO_PROJECT, type],
      )
    ).n;
  return (await count(P.owner)) + (await count(P.contractor)) + (await count(P.control));
};

// Primero: usa otra conexión (propietario de la base), que esperaría por las filas que esta
// transacción toque después (propuestas decididas, licencia de DEMO-001).
describe("propuesta de 12 meses (I8)", () => {
  it("12 meses de obra sin prórroga: propuesta; una prórroga aprobada la descarta", async () => {
    // Con la conexión del propietario de la base: se retrasa el inicio de una obra generada
    // sobre un solar (todo se revierte al final).
    const db = await connect(URL_OWNER);
    try {
      await db.query("begin");
      const work = (
        await db.query(
          `select pr.id, (select m.user_id from public.project_members m
                           where m.project_id = pr.id and m.membership_role = 'contratista'
                             and m.status = 'active' limit 1) as contractor
             from public.projects pr join public.properties p on p.id = pr.property_id
            where pr.phase = 'obra_activa' and p.build_status = 'solar' and pr.id::text like 'c3000000-%'
            order by pr.project_code limit 1`,
        )
      ).rows[0];
      assert.ok(work, "hay obras activas sobre solares en el seed");
      await db.query("update public.projects set start_date = current_date - 400 where id = $1", [
        work.id,
      ]);
      // Licencia vigente para poder pedir la prórroga.
      await db.query(
        `update public.licenses set status = 'issued', expires_at = current_date + 40
          where id = (internal.current_license($1)).id`,
        [work.id],
      );
      const run = (await as(db, null, CHECKS)).rows[0].r;
      assert.ok(run.proposals >= 1);
      const proposal = (
        await db.query(
          "select status from public.status_proposals where project_id = $1 and trigger_kind = '12_meses'",
          [work.id],
        )
      ).rows[0];
      assert.equal(proposal.status, "propuesta");

      const ids = (await db.query("select gen_random_uuid() as d, gen_random_uuid() as v")).rows[0];
      const doc = (
        await as(
          db,
          work.contractor,
          `select app.register_document($1, $2, $3, 'cronograma', 'Cronograma', null, false,
             'c.pdf', 'application/pdf', 10, $4, $5) as r`,
          [ids.d, ids.v, work.id, "d".repeat(64), `${work.id}/${ids.d}/${ids.v}_c.pdf`],
        )
      ).rows[0].r;
      const ext = (
        await as(db, work.contractor, REQUEST, [
          work.id,
          (await db.query("select (current_date + 120)::text as d")).rows[0].d,
          "Retraso por suministro de materiales",
          doc.document.id,
        ])
      ).rows[0];
      await as(db, P.admin, DECIDE, [ext.id, true, null]);
      const after = (
        await db.query(
          "select status, decision_note from public.status_proposals where project_id = $1 and trigger_kind = '12_meses'",
          [work.id],
        )
      ).rows[0];
      assert.equal(after.status, "descartada");
    } finally {
      await db.query("rollback");
      await db.end();
    }
  });
});

describe("vigencia y avisos a 60, 30 y 15 días", () => {
  it("la licencia vigente con los días que le quedan", async () => {
    const { s } = await tx.one(P.owner, STATUS, [DEMO_PROJECT]);
    assert.equal(s.license.license_number, "COSTASUR-LIC-0001");
    assert.equal(s.license.status, "issued");
    assert.ok(s.license.days_left > 60);
    assert.deepEqual(s.thresholds, [60, 30, 15]);
    assert.equal(s.max_extension_months, 12);
  });

  it("un solo aviso con el umbral alcanzado; la revisión no repite", async () => {
    await setExpiry(20);
    const before = await notices("license_expiring");
    const first = await tx.one(null, CHECKS);
    assert.ok(first.r.alerts >= 1);
    const sent = await notices("license_expiring");
    assert.equal(sent - before, 3, "propietario, contratista y Control de Obras");
    const marks = await tx.one(
      P.admin,
      `select array_agg(threshold_days order by threshold_days) as t from public.license_alerts where license_id = ${LICENSE}`,
    );
    assert.deepEqual(marks.t, [30, 60], "a 20 días cuentan el de 60 y el de 30, con un solo aviso");
    await tx.one(null, CHECKS);
    assert.equal(await notices("license_expiring"), sent, "no repite");
    await setExpiry(10);
    await tx.one(null, CHECKS);
    assert.equal(await notices("license_expiring"), sent + 3, "a 10 días, el aviso de 15");
  });
});

describe("prórroga antes del vencimiento, con cronograma nuevo", () => {
  let extension;

  it("quién la pide y qué exige", async () => {
    const until = await day(60);
    await tx.expectError(
      P.architect,
      REQUEST,
      [DEMO_PROJECT, until, "Lluvias de octubre", null],
      "42501",
    );
    await tx.expectError(
      P.contractor,
      REQUEST,
      [DEMO_PROJECT, until, "Lluvias de octubre", null],
      "CDE01",
    );
    const schedule = await registerDoc(
      tx,
      P.contractor,
      DEMO_PROJECT,
      "cronograma",
      "Cronograma nuevo",
    );
    const args = (u, reason = "Retraso por lluvias de octubre") => [
      DEMO_PROJECT,
      u,
      reason,
      schedule.documentId,
    ];
    await tx.expectError(P.contractor, REQUEST, args(await day(5)), "CDE01"); // antes del vencimiento actual
    await tx.expectError(P.contractor, REQUEST, args(await day(500)), "CDE01"); // más de 12 meses
    await tx.expectError(P.contractor, REQUEST, args(until, "corto"), "CDE01");
    extension = await tx.one(P.contractor, REQUEST, args(until));
    assert.equal(extension.status, "pendiente");
    // [0079] El cronograma de la prórroga no queda como revisión de Control de Obras.
    const orphan = await tx.one(
      P.admin,
      "select count(*)::int as n from app.department_workload() where title = 'Revisar «Cronograma nuevo»'",
    );
    assert.equal(orphan.n, 0);
    await tx.expectError(P.owner, REQUEST, args(await day(70)), "CDE01"); // ya hay una pendiente
  });

  it("la decide el Directorio (Administración General); aprobada, la licencia se extiende", async () => {
    await tx.expectError(P.control, DECIDE, [extension.id, true, null], "42501");
    await tx.expectError(P.admin, DECIDE, [extension.id, false, " "], "CDE01");
    const before = await notices("license_extension");
    const row = await tx.one(P.admin, DECIDE, [extension.id, true, "Justificado"]);
    assert.equal(row.status, "aprobada");
    const schedule = await tx.one(
      P.admin,
      "select d.cde_state from public.documents d join public.license_extensions e on e.schedule_document_id = d.id where e.id = $1",
      [extension.id],
    );
    assert.equal(schedule.cde_state, "published", "el cronograma queda vigente con la prórroga");
    const { s } = await tx.one(P.contractor, STATUS, [DEMO_PROJECT]);
    assert.equal(s.license.expires_at, await day(60));
    assert.equal(s.extensions[0].status, "aprobada");
    const marks = await tx.one(
      P.admin,
      `select count(*)::int as n from public.license_alerts where license_id = ${LICENSE}`,
    );
    assert.equal(marks.n, 0, "los avisos vuelven a empezar con la nueva fecha");
    assert.equal(await notices("license_extension"), before + 3);
    await tx.expectError(P.admin, DECIDE, [extension.id, false, "Tarde"], "CDE01");
  });

  it("vencida, la revisión la marca y ya no admite prórroga", async () => {
    await setExpiry(-1);
    await tx.one(null, CHECKS);
    const { s } = await tx.one(P.owner, STATUS, [DEMO_PROJECT]);
    assert.equal(s.license.status, "expired");
    const schedule = await registerDoc(
      tx,
      P.contractor,
      DEMO_PROJECT,
      "cronograma",
      "Otro cronograma",
    );
    await tx.expectError(
      P.contractor,
      REQUEST,
      [DEMO_PROJECT, await day(90), "Fuera de plazo ya", schedule.documentId],
      "CDE01",
    );
  });
});

describe("propuestas solar → villa (I8): el CDE propone, Control de Obras decide", () => {
  it("5 años desde la compra: propuesta en la bandeja, sin datos del propietario", async () => {
    const list = await tx.as(P.control, "select * from app.status_proposal_list()");
    assert.ok(list.rows.length > 0, "el seed deja propuestas de 5 años");
    assert.ok(list.rows.every((r) => r.trigger_kind === "5_anios" && r.status === "propuesta"));
    assert.ok(!("owner_user_id" in list.rows[0]));
    assert.equal((await tx.as(P.owner, "select * from app.status_proposal_list()")).rows.length, 0);
  });

  it("aceptar cambia el estatus con su evento; descartar exige motivo", async () => {
    const [first, second] = (await tx.as(P.control, "select * from app.status_proposal_list()"))
      .rows;
    const DECIDE_STATUS = "select * from app.decide_status_proposal($1, $2, $3)";
    await tx.expectError(P.owner, DECIDE_STATUS, [first.id, true, null], "42501");
    await tx.expectError(P.control, DECIDE_STATUS, [second.id, false, ""], "CDE01");
    const accepted = await tx.one(P.control, DECIDE_STATUS, [
      first.id,
      true,
      "Confirmado en sitio",
    ]);
    assert.equal(accepted.status, "aceptada");
    const property = await tx.one(
      P.admin,
      "select build_status from public.properties where id = $1",
      [first.property_id],
    );
    assert.equal(property.build_status, "villa");
    const events = await tx.one(
      P.admin,
      "select count(*)::int as n from public.property_events where property_id = $1 and event_type = 'status_change'",
      [first.property_id],
    );
    assert.equal(events.n, 1);
    await tx.expectError(P.control, DECIDE_STATUS, [first.id, false, "Otra vez"], "CDE01");
    const discarded = await tx.one(P.control, DECIDE_STATUS, [
      second.id,
      false,
      "Sigue siendo solar",
    ]);
    assert.equal(discarded.status, "descartada");
  });
});
