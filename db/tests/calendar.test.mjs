// Calendario nativo, supervisor por expediente y amonestaciones (migración 0030) con RLS activo.
// Todo ocurre en una transacción que se revierte al final.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import dotenv from "dotenv";
import pg from "pg";

dotenv.config({ path: new URL("../../.env", import.meta.url), quiet: true });

const URL_APP =
  process.env.DATABASE_URL_APP ?? "postgres://cde_app:cde_app_local@localhost:55432/costasur_cde";

const P = {
  admin: "a0000000-0000-4000-8000-000000000001",
  gobernanza: "a0000000-0000-4000-8000-000000000002",
  owner: "a0000000-0000-4000-8000-000000000003",
  architect: "a0000000-0000-4000-8000-000000000004",
  contractor: "a0000000-0000-4000-8000-000000000005",
  control: "a0000000-0000-4000-8000-000000000007",
  legal: "a0000000-0000-4000-8000-000000000008",
  electrica: "a0000000-0000-4000-8000-000000000009",
};
const PROJECT = "b0000000-0000-4000-8000-000000000001";
// Lunes 3 de marzo de 2031, hora de Santo Domingo (UTC-4): fechas fijas, sin depender de "hoy".
const at = (hhmm) => `2031-03-03T${hhmm}:00-04:00`;

let db;

async function as(userId, sql, params = []) {
  await db.query("select set_config('app.user_id', $1, true)", [userId]);
  return db.query(sql, params);
}

async function expectError(userId, sql, params, sqlstate) {
  await db.query("savepoint attempt");
  try {
    await as(userId, sql, params);
    assert.fail(`se esperaba el error ${sqlstate}`);
  } catch (error) {
    if (error.name === "AssertionError") throw error;
    assert.equal(error.code, sqlstate, error.message);
  } finally {
    await db.query("rollback to savepoint attempt");
  }
}

const CREATE =
  "select * from app.create_calendar_activity($1,$2,$3,$4,$5,$6,$7,null,false,null,$8)";

const createActivity = (userId, opts = {}) =>
  as(userId, CREATE, [
    opts.project === undefined ? PROJECT : opts.project,
    opts.department ?? null,
    opts.supervisor === undefined ? P.control : opts.supervisor,
    opts.type ?? "inspeccion",
    opts.title ?? "Inspección de estructura",
    opts.starts ?? at("10:00"),
    opts.ends ?? at("11:00"),
    opts.visibility ?? null,
  ]);

describe("calendario nativo (0030)", () => {
  let controlDepartment;
  let activityId;

  before(async () => {
    db = new pg.Client({ connectionString: URL_APP });
    await db.connect();
    await db.query("begin");
    controlDepartment = (
      await as(P.admin, "select id from public.departments where slug = 'control_obras'")
    ).rows[0].id;
  });
  after(async () => {
    await db.query("rollback");
    await db.end();
  });

  it("solo el personal de departamentos programa actividades", async () => {
    await expectError(
      P.owner,
      CREATE,
      [PROJECT, null, null, "reunion", "Reunión", at("09:00"), at("09:30"), null],
      "42501",
    );
    await expectError(
      P.contractor,
      CREATE,
      [PROJECT, null, null, "reunion", "Reunión", at("09:00"), at("09:30"), null],
      "42501",
    );
    await expectError(
      P.control,
      CREATE,
      [PROJECT, null, null, "reunion", "Reunión", at("10:00"), at("09:00"), null],
      "CDE01",
    );
    await expectError(
      P.control,
      CREATE,
      [null, null, null, "reunion", "Reunión", at("09:00"), at("09:30"), "project_members"],
      "CDE01",
    );
  });

  it("Control de Obras programa una inspección y queda como organizador", async () => {
    const { rows } = await createActivity(P.control);
    activityId = rows[0].id;
    assert.equal(rows[0].status, "scheduled");
    assert.equal(rows[0].visibility, "project_members");
    const participants = await as(
      P.control,
      "select user_id, participant_role, response_status from public.calendar_activity_participants where activity_id = $1",
      [activityId],
    );
    assert.deepEqual(participants.rows, [
      { user_id: P.control, participant_role: "organizer", response_status: "accepted" },
    ]);
    const event = await as(
      P.admin,
      "select count(*)::int n from public.workflow_events where entity_id = $1 and event_type = 'calendar_activity_created'",
      [activityId],
    );
    assert.equal(event.rows[0].n, 1);
  });

  it("impide solapes del mismo expediente o supervisor, pero admite actividades contiguas", async () => {
    await expectError(
      P.control,
      CREATE,
      [PROJECT, null, null, "visita", "Visita", at("10:30"), at("11:30"), null],
      "CDE01",
    );
    await expectError(
      P.control,
      CREATE,
      [null, null, P.control, "reunion", "Otra", at("10:59"), at("12:00"), null],
      "CDE01",
    );
    const next = await createActivity(P.control, {
      title: "Seguimiento contiguo",
      type: "seguimiento",
      starts: at("11:00"),
      ends: at("12:00"),
    });
    assert.equal(next.rows[0].status, "scheduled");
  });

  it("la visibilidad se respeta por RLS", async () => {
    const internal = await createActivity(P.control, {
      title: "Coordinación interna",
      type: "reunion",
      supervisor: null,
      department: controlDepartment,
      visibility: "department_internal",
      starts: at("14:00"),
      ends: at("15:00"),
    });
    const ownerView = await as(
      P.owner,
      "select id from public.calendar_activities where id = any($1::uuid[])",
      [[activityId, internal.rows[0].id]],
    );
    assert.deepEqual(
      ownerView.rows.map((r) => r.id),
      [activityId],
      "el propietario ve la inspección del expediente, no la coordinación interna",
    );
    const legalView = await as(
      P.legal,
      "select count(*)::int n from public.calendar_activities where id = $1",
      [internal.rows[0].id],
    );
    assert.equal(legalView.rows[0].n, 0, "Legal no pertenece al departamento de Control");
    const controlView = await as(
      P.control,
      "select count(*)::int n from public.calendar_activities where id = $1",
      [internal.rows[0].id],
    );
    assert.equal(controlView.rows[0].n, 1);
  });

  it("busca huecos libres en horario laboral sin pisar actividades vigentes", async () => {
    const { rows } = await as(
      P.control,
      "select starts_at from app.find_calendar_slots(60, date '2031-03-03', $1, $2, null, 20)",
      [PROJECT, P.control],
    );
    // Santo Domingo no tiene horario de verano: siempre UTC-4.
    const hours = rows
      .filter((r) => r.starts_at < new Date(at("23:59")))
      .map((r) => new Date(r.starts_at.getTime() - 4 * 3600_000).toISOString().slice(11, 16));
    assert.equal(hours[0], "08:00");
    assert.ok(!hours.includes("10:00"), "10:00 está ocupado");
    assert.ok(!hours.includes("11:00"), "11:00 está ocupado");
    assert.ok(!hours.includes("09:30"), "09:30-10:30 se cruza con la inspección");
    assert.ok(hours.includes("12:00"));
    await expectError(
      P.owner,
      "select * from app.find_calendar_slots(60, date '2031-03-03', $1)",
      [PROJECT],
      "42501",
    );
    await expectError(
      P.control,
      "select * from app.find_calendar_slots(5, date '2031-03-03', $1)",
      [PROJECT],
      "CDE01",
    );
  });

  it("reprograma sin solapes y solo quien gestiona la actividad", async () => {
    await expectError(
      P.contractor,
      "select * from app.reschedule_calendar_activity($1, $2, $3)",
      [activityId, at("16:00"), at("17:00")],
      "42501",
    );
    await expectError(
      P.control,
      "select * from app.reschedule_calendar_activity($1, $2, $3)",
      [activityId, at("11:30"), at("12:30")],
      "CDE01",
    );
    const { rows } = await as(
      P.control,
      "select * from app.reschedule_calendar_activity($1, $2, $3)",
      [activityId, at("16:00"), at("17:00")],
    );
    assert.equal(rows[0].status, "rescheduled");
    await expectError(
      P.gobernanza,
      "select * from app.reschedule_calendar_activity($1, $2, $3)",
      [activityId, at("16:00"), at("17:00")],
      "CDE04",
    );
  });

  it("invita participantes del expediente y cada uno responde por sí mismo", async () => {
    await as(P.control, "select * from app.add_calendar_participant($1, $2)", [
      activityId,
      P.owner,
    ]);
    await expectError(
      P.control,
      "select * from app.add_calendar_participant($1, $2)",
      [activityId, P.owner],
      "CDE01",
    );
    await expectError(
      P.control,
      "select * from app.add_calendar_participant($1, $2)",
      [activityId, P.gobernanza],
      "CDE01",
    );
    await expectError(
      P.architect,
      "select * from app.add_calendar_participant($1, $2)",
      [activityId, P.contractor],
      "42501",
    );
    const notified = await as(
      P.owner,
      // Solo las creadas en esta transacción (now() = inicio de la transacción).
      "select count(*)::int n from public.notifications where notification_type = 'calendar_invitation' and created_at >= now()",
    );
    assert.equal(notified.rows[0].n, 1);

    const { rows } = await as(
      P.owner,
      "select * from app.respond_calendar_activity($1, 'accepted')",
      [activityId],
    );
    assert.equal(rows[0].response_status, "accepted");
    await expectError(
      P.electrica,
      "select * from app.respond_calendar_activity($1, 'accepted')",
      [activityId],
      "42501",
    );
  });

  it("una actividad cancelada libera el hueco y ya no se reprograma", async () => {
    await as(P.control, "select * from app.set_calendar_activity_status($1, 'cancelled')", [
      activityId,
    ]);
    await expectError(
      P.control,
      "select * from app.reschedule_calendar_activity($1, $2, $3)",
      [activityId, at("08:00"), at("09:00")],
      "CDE01",
    );
    const again = await createActivity(P.control, {
      title: "Nueva inspección",
      starts: at("16:00"),
      ends: at("17:00"),
    });
    assert.equal(again.rows[0].status, "scheduled");
  });
});

describe("supervisor y amonestaciones (0030)", () => {
  before(async () => {
    db = new pg.Client({ connectionString: URL_APP });
    await db.connect();
    await db.query("begin");
  });
  after(async () => {
    await db.query("rollback");
    await db.end();
  });

  it("Control de Obras asigna supervisor principal (uno activo a la vez)", async () => {
    // Expediente nuevo dentro de la transacción: las pruebas de API pueden haber dejado
    // un supervisor confirmado en el expediente demo.
    const lot = (
      await as(P.owner, "select id from public.properties where property_code = 'DEMO-LOTE-006'")
    ).rows[0].id;
    const project = (
      await as(
        P.owner,
        "select id from app.create_project($1, null, 'Casa con supervisor', 'obra_nueva', 'architect.demo@costasur.com')",
        [lot],
      )
    ).rows[0].id;

    await expectError(
      P.contractor,
      "select * from app.assign_project_supervisor($1, $2)",
      [project, P.control],
      "CDE04",
    );
    await expectError(
      P.legal, // miembro (revisor) que ve el expediente, pero no es Control de Obras
      "select * from app.assign_project_supervisor($1, $2)",
      [project, P.control],
      "42501",
    );
    await expectError(
      P.control,
      "select * from app.assign_project_supervisor($1, $2)",
      [project, P.architect],
      "CDE01",
    );
    const { rows } = await as(
      P.control,
      "select * from app.assign_project_supervisor($1, $2, 'Responsable de obra')",
      [project, P.control],
    );
    assert.equal(rows[0].status, "active");
    await expectError(
      P.control,
      "select * from app.assign_project_supervisor($1, $2)",
      [project, P.control],
      "CDE01",
    );
    const visible = await as(
      P.owner,
      "select count(*)::int n from public.project_supervisor_assignments where project_id = $1",
      [project],
    );
    assert.equal(visible.rows[0].n, 1, "el propietario ve quién supervisa su obra");
  });

  it("amonestación: borrador → emitida → respondida → resuelta, con RLS", async () => {
    await expectError(
      P.contractor,
      "select * from app.create_enforcement_action($1,'amonestacion','Falta de señalización','Sin vallado perimetral',$2)",
      [PROJECT, P.architect],
      "42501",
    );
    await expectError(
      P.control,
      "select * from app.create_enforcement_action($1,'amonestacion','Falta de señalización','Sin vallado perimetral',$2)",
      [PROJECT, P.owner],
      "CDE01",
    );
    const created = await as(
      P.control,
      "select * from app.create_enforcement_action($1,'amonestacion','Falta de señalización','Sin vallado perimetral',$2)",
      [PROJECT, P.contractor],
    );
    const id = created.rows[0].id;
    assert.equal(created.rows[0].status, "draft");

    const draftView = await as(
      P.contractor,
      "select count(*)::int n from public.project_enforcement_actions where id = $1",
      [id],
    );
    assert.equal(draftView.rows[0].n, 0, "el borrador no es visible para el destinatario");

    await as(P.control, "select * from app.set_enforcement_status($1, 'issued')", [id]);
    const issuedView = await as(
      P.contractor,
      "select status from public.project_enforcement_actions where id = $1",
      [id],
    );
    assert.equal(issuedView.rows[0].status, "issued");
    const ownerView = await as(
      P.owner,
      "select count(*)::int n from public.project_enforcement_actions where id = $1",
      [id],
    );
    assert.equal(ownerView.rows[0].n, 0, "el propietario no ve amonestaciones ajenas");

    await expectError(
      P.contractor,
      "select * from app.set_enforcement_status($1, 'responded', '')",
      [id],
      "CDE01",
    );
    await expectError(
      P.contractor,
      "select * from app.set_enforcement_status($1, 'resolved', 'yo mismo')",
      [id],
      "42501",
    );
    await as(
      P.contractor,
      "select * from app.set_enforcement_status($1, 'responded', 'Vallado instalado')",
      [id],
    );
    await expectError(
      P.control,
      "select * from app.set_enforcement_status($1, 'resolved', null)",
      [id],
      "CDE01",
    );
    const resolved = await as(
      P.control,
      "select * from app.set_enforcement_status($1, 'resolved', 'Verificado en visita')",
      [id],
    );
    assert.equal(resolved.rows[0].status, "resolved");
    await expectError(
      P.control,
      "select * from app.set_enforcement_status($1, 'issued')",
      [id],
      "CDE01",
    );

    const audit = await as(
      P.gobernanza,
      "select count(*)::int n from public.audit_events where entity_type = 'project_enforcement_actions' and entity_id = $1",
      [id],
    );
    assert.ok(audit.rows[0].n >= 4, "cada cambio queda en la auditoría");
  });

  it("cde_app no puede escribir directamente en las tablas del calendario", async () => {
    await expectError(
      P.admin,
      "insert into public.calendar_activities (organizer_id, activity_type, title, starts_at, ends_at, visibility) values ($1,'otra','Directo',now(),now() + interval '1 hour','participants')",
      [P.admin],
      "42501",
    );
    await expectError(
      P.admin,
      "update public.project_enforcement_actions set status = 'cancelled'",
      [],
      "42501",
    );
  });
});
