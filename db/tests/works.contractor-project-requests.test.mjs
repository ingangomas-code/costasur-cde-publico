// Pruebas de 0020_contractor_project_requests.sql: solicitud de proyecto del contratista
// con revision doble Legal + Control de Obras. Requiere: npm run db:up && npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { MISSING, P, openTx } from "./works.helpers.mjs";

let tx;

before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

const CREATE =
  "select * from app.create_contractor_project_request($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)";
const REVIEW = "select * from app.review_contractor_project_request($1, $2, $3, $4)";

const request = (overrides = {}) => {
  const base = {
    reference: "demo-lote-006",
    title: "Casa en el solar",
    type: "obra_nueva",
    ownerName: "Propietario Demo",
    ownerEmail: "Owner.Demo@costasur.com",
    architectEmail: "architect.demo@costasur.com",
    company: "Constructora Demo SRL",
    phone: "809-555-0100",
    items: "Losa, barandas y drenaje.",
    duration: "3 meses",
    ...overrides,
  };
  return [
    base.reference,
    base.title,
    base.type,
    base.ownerName,
    base.ownerEmail,
    base.architectEmail,
    base.company,
    base.phone,
    base.items,
    base.duration,
  ];
};

describe("crear la solicitud", () => {
  it("solo un arquitecto o un contratista activo puede solicitar (42501)", async () => {
    for (const user of [P.owner, P.control, P.legal, null]) {
      await tx.expectError(user, CREATE, request(), "42501");
    }
  });

  it("valida tipo, campos obligatorios y arquitecto", async () => {
    await tx.expectError(P.contractor, CREATE, request({ type: "reparacion" }), "CDE01");
    await tx.expectError(P.contractor, CREATE, request({ items: "  " }), "CDE01");
    await tx.expectError(
      P.contractor,
      CREATE,
      request({ architectEmail: "control.demo@costasur.com" }),
      "CDE01",
    );
  });

  it("el contratista crea la solicitud y Legal y Control de Obras reciben aviso", async () => {
    const row = await tx.one(P.contractor, CREATE, request());
    assert.equal(row.status, "submitted");
    assert.equal(row.legal_status, "pending");
    assert.equal(row.control_status, "pending");
    assert.equal(row.property_reference, "DEMO-LOTE-006");
    assert.equal(row.owner_email, "owner.demo@costasur.com");
    for (const user of [P.legal, P.control]) {
      const n = await tx.one(
        user,
        "select count(*)::int n from public.notifications where notification_type = 'contractor_project_request'",
      );
      assert.equal(n.n, 1);
    }
  });

  it("no admite otra solicitud en trámite para el mismo activo", async () => {
    await tx.expectError(P.contractor, CREATE, request({ reference: "DEMO-LOTE-006 " }), "CDE01");
  });

  it("RLS: la ven quien solicita, Legal, Control y Administración; nadie más", async () => {
    const count = async (user) =>
      (await tx.one(user, "select count(*)::int n from public.contractor_project_requests")).n;
    for (const user of [P.contractor, P.legal, P.control, P.admin])
      assert.equal(await count(user), 1);
    for (const user of [P.owner, P.architect, P.gobernanza, P.review, P.electrica]) {
      assert.equal(await count(user), 0);
    }
  });

  it("cde_app no puede insertar ni actualizar directamente", async () => {
    await tx.expectError(
      P.contractor,
      "update public.contractor_project_requests set status = 'approved'",
      [],
      "42501",
    );
    await tx.expectError(
      P.contractor,
      `insert into public.contractor_project_requests
         (requested_by, property_reference, project_title, project_type, owner_name, owner_email,
          company_name, work_items, estimated_duration)
       values ($1, 'X', 'X', 'otro', 'X', 'x@x.com', 'X', 'X', 'X')`,
      [P.contractor],
      "42501",
    );
  });
});

describe("revisión doble", () => {
  let requestId;

  before(async () => {
    requestId = (
      await tx.one(P.contractor, "select id from public.contractor_project_requests limit 1")
    ).id;
  });

  it("solo Legal revisa por Legal y solo Control por Control (42501)", async () => {
    await tx.expectError(P.control, REVIEW, [requestId, "legal", "approved", null], "42501");
    await tx.expectError(P.legal, REVIEW, [requestId, "control_obras", "approved", null], "42501");
    await tx.expectError(P.contractor, REVIEW, [requestId, "legal", "approved", null], "42501");
    await tx.expectError(
      P.electrica,
      REVIEW,
      [requestId, "control_obras", "in_review", null],
      "42501",
    );
  });

  it("reglas: inexistente, departamento o decisión inválidos y rechazo sin motivo", async () => {
    await tx.expectError(P.legal, REVIEW, [MISSING, "legal", "approved", null], "CDE04");
    await tx.expectError(P.legal, REVIEW, [requestId, "finanzas", "approved", null], "CDE01");
    await tx.expectError(P.legal, REVIEW, [requestId, "legal", "pending", null], "CDE01");
    await tx.expectError(P.legal, REVIEW, [requestId, "legal", "rejected", " "], "CDE01");
  });

  it("Control aprueba primero: la solicitud queda en revisión y no hay expediente", async () => {
    const row = await tx.one(P.control, REVIEW, [
      requestId,
      "control_obras",
      "approved",
      "Empresa en regla.",
    ]);
    assert.equal(row.status, "in_review");
    assert.equal(row.control_reviewed_by, P.control);
    assert.equal(row.project_id, null);
    await tx.expectError(P.control, REVIEW, [requestId, "control_obras", "rejected", "x"], "CDE01");
  });

  it("Legal aprueba: se abre el expediente sobre el activo existente con todos los gates", async () => {
    const before = await tx.one(P.admin, "select count(*)::int n from public.properties");
    const row = await tx.one(P.legal, REVIEW, [
      requestId,
      "legal",
      "approved",
      "Titularidad verificada.",
    ]);
    assert.equal(row.status, "approved");
    assert.ok(row.project_id);
    assert.equal(row.owner_user_id, P.owner);

    const after = await tx.one(P.admin, "select count(*)::int n from public.properties");
    assert.equal(after.n, before.n, "no se crea ningún activo nuevo");

    const project = await tx.one(P.admin, "select * from public.projects where id = $1", [
      row.project_id,
    ]);
    assert.equal(project.phase, "autorizacion_inicial");
    assert.equal(project.property_id, row.property_id);
    assert.equal(project.project_type, "obra_nueva");
    assert.equal(project.created_by, P.contractor);

    const members = await tx.as(
      P.admin,
      `select user_id, membership_role, status from public.project_members
       where project_id = $1 and membership_role in ('propietario', 'contratista', 'arquitecto')
       order by membership_role`,
      [row.project_id],
    );
    assert.deepEqual(members.rows, [
      { user_id: P.architect, membership_role: "arquitecto", status: "pending" },
      { user_id: P.contractor, membership_role: "contratista", status: "pending" },
      { user_id: P.owner, membership_role: "propietario", status: "active" },
    ]);

    const ownerSees = await tx.one(
      P.owner,
      "select count(*)::int n from public.projects where id = $1",
      [row.project_id],
    );
    assert.equal(ownerSees.n, 1);
    const contractorSees = await tx.one(
      P.contractor,
      "select count(*)::int n from public.projects where id = $1",
      [row.project_id],
    );
    assert.equal(
      contractorSees.n,
      0,
      "el contratista solo entra cuando el propietario lo autoriza",
    );

    const notified = await tx.one(
      P.owner,
      "select count(*)::int n from public.notifications where notification_type = 'contractor_project_approved'",
    );
    assert.equal(notified.n, 1);
    const event = await tx.one(
      P.owner,
      "select metadata from public.workflow_events where project_id = $1 and event_type = 'project_created'",
      [row.project_id],
    );
    assert.equal(event.metadata.source, "contractor_project_request");

    await tx.expectError(P.legal, REVIEW, [requestId, "legal", "in_review", null], "CDE01");
  });

  it("deja rastro en la auditoría", async () => {
    const audit = await tx.one(
      P.gobernanza,
      "select count(*)::int n from public.audit_events where entity_type = 'contractor_project_requests' and entity_id = $1",
      [requestId],
    );
    assert.ok(audit.n >= 3);
  });
});

describe("rechazos y validación de titularidad", () => {
  it("Legal no aprueba si el activo no pertenece al propietario indicado", async () => {
    const row = await tx.one(
      P.contractor,
      CREATE,
      request({ reference: "DEMO-VILLA-002", architectEmail: null }),
    );
    await tx.expectError(P.legal, REVIEW, [row.id, "legal", "approved", null], "CDE01");
    const missing = await tx.one(P.contractor, CREATE, request({ reference: "NO-EXISTE-999" }));
    await tx.expectError(P.legal, REVIEW, [missing.id, "legal", "approved", null], "CDE01");
  });

  it("un rechazo de cualquiera de los dos cierra la solicitud", async () => {
    const row = await tx.one(P.contractor, CREATE, request({ reference: "DEMO-VILLA-001" }));
    const inReview = await tx.one(P.legal, REVIEW, [row.id, "legal", "in_review", null]);
    assert.equal(inReview.status, "in_review");
    const rejected = await tx.one(P.control, REVIEW, [
      row.id,
      "control_obras",
      "rejected",
      "Alcance incompleto.",
    ]);
    assert.equal(rejected.status, "rejected");
    assert.equal(rejected.project_id, null);
    await tx.expectError(P.legal, REVIEW, [row.id, "legal", "approved", null], "CDE01");
    const notes = await tx.one(
      P.contractor,
      "select count(*)::int n from public.notifications where notification_type = 'contractor_project_request_review'",
    );
    assert.ok(notes.n >= 3);
    const again = await tx.one(P.contractor, CREATE, request({ reference: "DEMO-VILLA-001" }));
    assert.equal(again.status, "submitted", "tras un rechazo se puede volver a solicitar");
  });
});
