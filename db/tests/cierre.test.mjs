// R4.1 · Cierre de obra (migración 0069, Manual 2026 §10).
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { URL_OWNER, as, connect } from "./lib/session.mjs";
import { DEMO_PROJECT, P, completeRegistration, openTx, registerDoc } from "./works.helpers.mjs";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

const STATUS = "select app.closure_status($1) as s";
const REQUEST = "select * from app.request_closure($1)";
const DEBRIS = "select * from app.record_debris_inspection($1, $2, $3)";
const CLOSE = "select * from app.close_works($1, $2)";
// [0084] Certificado de Terminación de Obra: verificación de 11 puntos, firma del inspector y
// emisión del jefe de Control de Obras; solo entonces se archiva.
const SAVE = "select * from app.save_closure_verification($1, $2::jsonb, $3, $4)";
const SIGN = "select * from app.sign_closure_verification($1)";
const ISSUE = "select * from app.issue_closure_certificate($1, $2)";
const POINTS = [
  "planos",
  "as_built",
  "linderos",
  "alturas",
  "areas",
  "area_anexa",
  "paisajismo",
  "instalaciones",
  "escombros",
  "nada_abierto",
  "sanciones",
];
const items = (failing = []) =>
  JSON.stringify(
    POINTS.map((key) => ({
      key,
      result: failing.includes(key) ? "no_conforme" : "conforme",
      note: failing.includes(key) ? "Pendiente" : null,
    })),
  );

// Primero: usa otra conexión (propietario de la base) sobre una obra generada.
describe("obra nueva sobre un solar: el cierre cambia el estatus a villa", () => {
  it("con Mensura verificada, acta, as built y escombros, la obra se archiva y el activo pasa a villa", async () => {
    const db = await connect(URL_OWNER);
    try {
      await db.query("begin");
      const work = (
        await db.query(
          `select pr.id, pr.property_id,
                  (select m.user_id from public.project_members m where m.project_id = pr.id
                     and m.membership_role = 'contratista' and m.status = 'active' limit 1) as contractor
             from public.projects pr join public.properties p on p.id = pr.property_id
            where pr.phase = 'obra_activa' and pr.project_type = 'obra_nueva'
              and p.build_status = 'solar' and pr.id::text like 'c3000000-%'
            order by pr.project_code limit 1`,
        )
      ).rows[0];
      assert.ok(work, "hay obras nuevas activas sobre solares en el seed");
      // Todos los puntos de Mensura verificados (atajo de preparación).
      await db.query(
        `insert into public.survey_requests (project_id, checkpoint_key, status, requested_at,
           requested_for, details, response_due, scheduled_on, result, result_at)
         select $1, p ->> 'clave', 'realizada', now() - interval '2 days', current_date,
                'Verificación (prueba)', current_date, current_date, 'conforme', now()
           from kb.settings s, jsonb_array_elements(s.value -> 'puntos') p
          where s.key = 'mensura'
         on conflict do nothing`,
        [work.id],
      );
      await as(db, work.contractor, REQUEST, [work.id]);
      const before = (await as(db, P.admin, STATUS, [work.id])).rows[0].s;
      assert.equal(before.phase, "cierre");
      assert.equal(before.will_become_villa, true);
      assert.deepEqual(before.missing, [
        "Acta de terminación",
        "Planos as built (exteriores y equipos)",
        "Inspección de retiro de escombros y provisionales",
      ]);
      for (const category of ["acta_terminacion", "as_built"]) {
        const d = randomUUID();
        const v = randomUUID();
        await as(
          db,
          work.contractor,
          "select app.register_document($1,$2,$3,$4,$5,null,false,'a.pdf','application/pdf',10,$6,$7)",
          [d, v, work.id, category, category, "a".repeat(64), `${work.id}/${d}/${v}_a.pdf`],
        );
      }
      await as(db, P.admin, "select * from app.record_debris_inspection($1, current_date, null)", [
        work.id,
      ]);
      // Hoy en Casa de Campo (no en UTC: de noche en Santo Domingo, UTC ya es mañana).
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(
        new Date(),
      );
      await as(db, P.admin, SAVE, [work.id, items(), today, null]);
      await as(db, P.admin, SIGN, [work.id]);
      const certificate = (await as(db, P.admin, ISSUE, [work.id, "Obra terminada"])).rows[0];
      assert.match(certificate.certificate_number, /^CT-\d{4}-\d{4}$/);
      const closed = (await db.query("select phase from public.projects where id = $1", [work.id]))
        .rows[0];
      assert.equal(closed.phase, "archivo");
      const property = (
        await db.query("select build_status from public.properties where id = $1", [
          work.property_id,
        ])
      ).rows[0];
      assert.equal(property.build_status, "villa");
      const events = (
        await db.query(
          `select array_agg(event_type order by event_type) as t from public.property_events
            where property_id = $1 and event_type in ('status_change', 'works_closed')`,
          [work.property_id],
        )
      ).rows[0];
      assert.deepEqual(events.t, ["status_change", "works_closed"]);
    } finally {
      await db.query("rollback");
      await db.end();
    }
  });
});

describe("cierre de un mantenimiento (sin as built ni Mensura)", () => {
  let project;

  it("solo con la obra activa; lo pide el contratista", async () => {
    const lot = await tx.one(
      P.owner,
      "select id from public.properties where property_code = 'DEMO-LOTE-006'",
    );
    project = (
      await tx.one(
        P.owner,
        "select * from app.create_project($1, null, 'Mantenimiento a cerrar', 'mantenimiento', 'architect.demo@costasur.com')",
        [lot.id],
      )
    ).id;
    const { versionId } = await registerDoc(tx, P.architect, project, "autorizacion", "Carta");
    await tx.as(
      P.review,
      "select * from app.submit_workflow_review($1, $2, 'autorizacion', 'aprobado', 'ok')",
      [project, versionId],
    );
    await tx.expectError(P.contractor, REQUEST, [project], "CDE04"); // aún no es miembro
    await tx.as(
      P.owner,
      "select * from app.authorize_contractor($1, 'contractor.demo@costasur.com')",
      [project],
    );
    await tx.expectError(P.contractor, REQUEST, [project], "CDE01"); // inicio de obra
    await completeRegistration(tx, project);
    await tx.as(P.control, "select * from app.issue_works_license($1)", [project]);
    await tx.expectError(P.legal, REQUEST, [project], "42501");
    const row = await tx.one(P.contractor, REQUEST, [project]);
    assert.equal(row.phase, "cierre");
  });

  it("sin acta ni escombros no se cierra; la inspección es de Control y no a futuro", async () => {
    const s = (await tx.one(P.owner, STATUS, [project])).s;
    assert.equal(s.needs_as_built, false);
    assert.equal(s.will_become_villa, false);
    assert.deepEqual(s.missing, [
      "Acta de terminación",
      "Inspección de retiro de escombros y provisionales",
    ]);
    await tx.expectError(P.control, CLOSE, [project, null], "CDE01");
    await tx.expectError(P.contractor, DEBRIS, [project, "2026-01-10", null], "42501");
    const future = (await tx.one(P.admin, "select (current_date + 3)::text as d")).d;
    await tx.expectError(P.control, DEBRIS, [project, future, null], "CDE01");
  });

  it("con todo, Control cierra: archivo, sin cambio de estatus (mantenimiento)", async () => {
    await registerDoc(tx, P.contractor, project, "acta_terminacion", "Acta de terminación");
    const today = (await tx.one(P.admin, "select current_date::text as d")).d;
    // [0079] No conforme: queda la inspección, el cierre sigue pendiente y exige qué falta.
    const RESULT = "select * from app.record_debris_result($1, $2, $3, $4)";
    await tx.expectError(P.control, RESULT, [project, today, "no_conforme", " "], "CDE01");
    await tx.expectError(P.control, RESULT, [project, today, "regular", null], "22023");
    await tx.as(P.control, RESULT, [project, today, "no_conforme", "Quedan escombros en la acera"]);
    const pendingClose = (await tx.one(P.owner, STATUS, [project])).s;
    assert.ok(pendingClose.missing.includes("Inspección de retiro de escombros y provisionales"));
    await tx.expectError(P.control, CLOSE, [project, "Conforme"], "CDE01");
    await tx.as(P.control, RESULT, [project, today, "conforme", "Área limpia"]);
    await tx.expectError(P.contractor, CLOSE, [project, null], "42501");
    // Sin certificado no se archiva.
    await tx.expectError(P.control, CLOSE, [project, "Conforme"], "CDE01");
    // La verificación la hace Control de Obras: el contratista no.
    await tx.expectError(P.contractor, SAVE, [project, items(), today, null], "42501");
    // Ronda 1 no conforme: lista de pendientes y no se emite.
    await tx.as(P.control, SAVE, [project, items(["paisajismo"]), today, "Primera visita"]);
    const round1 = await tx.one(P.control, SIGN, [project]);
    assert.equal(round1.status, "no_conforme");
    await tx.expectError(P.control, ISSUE, [project, null], "CDE01");
    const afterRound1 = (await tx.one(P.owner, STATUS, [project])).s;
    assert.deepEqual(afterRound1.rounds[0].pending, [
      "Paisajismo, verja y fachada conforme a lo aprobado",
    ]);
    // Ronda 2 conforme: firma el inspector y emite el jefe de Control de Obras.
    const round2 = await tx.one(P.control, SAVE, [project, items(), today, "Reinspección"]);
    assert.equal(round2.round, 2);
    await tx.expectError(P.control, SIGN, [DEMO_PROJECT], "CDE01"); // no está en cierre
    const signed = await tx.one(P.control, SIGN, [project]);
    assert.equal(signed.status, "firmada_inspector");
    await tx.expectError(P.contractor, ISSUE, [project, null], "42501");
    const issued = await tx.one(P.control, ISSUE, [project, "Conforme"]);
    assert.equal(issued.status, "emitido");
    assert.match(issued.certificate_number, /^CT-\d{4}-\d{4}$/);
    const closed = await tx.one(P.admin, "select phase from public.projects where id = $1", [
      project,
    ]);
    assert.equal(closed.phase, "archivo");
    const s = (await tx.one(P.owner, STATUS, [project])).s;
    assert.ok(s.closed_at);
    assert.equal(s.status_changed, false);
    assert.equal(s.certificate.number, issued.certificate_number);
    // El certificado lleva solo la propiedad: ni nombre ni datos del propietario.
    const data = (await tx.one(P.owner, "select app.closure_certificate($1) as c", [project])).c;
    assert.equal(data.items.length, 11);
    assert.ok(!JSON.stringify(data).includes("Propietario Demo"));
    const lot = await tx.one(
      P.admin,
      "select build_status from public.properties where property_code = 'DEMO-LOTE-006'",
    );
    assert.equal(lot.build_status, "solar");
    await tx.expectError(P.control, CLOSE, [project, null], "CDE01"); // ya archivado
  });

  it("una obra con Mensura pendiente no cierra (G2)", async () => {
    await tx.as(P.contractor, REQUEST, [DEMO_PROJECT]);
    const s = (await tx.one(P.control, STATUS, [DEMO_PROJECT])).s;
    assert.ok(s.missing.some((m) => m.startsWith("Mensura:")));
  });
});
