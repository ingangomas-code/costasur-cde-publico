// Solar solo con obra nueva o limpieza, y abrir el proyecto ya es la autorización (0085).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { P, freeOwnerLot, openTx } from "./works.helpers.mjs";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

const CREATE = "select * from app.create_project($1, null, $2, $3, $4)";
const PENDING = "select app.my_pending_assignments() as items";
const STATUS = "select app.assignment_status($1) as s";
const LETTER = "select app.authorization_letter($1) as c";
const ACCEPT = "select * from app.accept_assignment($1, $2)";
const DECLINE = "select * from app.decline_assignment($1, $2)";
const ARCHITECT = "architect.demo@costasur.com";
const CONTRACTOR = "contractor.demo@costasur.com";

describe("un solar sin construir solo admite obra nueva o limpieza", () => {
  it("remodelación, anexo, demolición, paisajismo o paneles sobre un solar → CDE01", async () => {
    const lot = await freeOwnerLot(tx);
    for (const type of ["remodelacion", "anexo", "demolicion", "paisajismo", "paneles_solares"]) {
      await tx.expectError(P.owner, CREATE, [lot, "No cabe", type, ARCHITECT], "CDE01");
    }
  });

  it("la limpieza del solar (mantenimiento) sí, y no se amplía a remodelación", async () => {
    const lot = await freeOwnerLot(tx, "mantenimiento");
    const project = await tx.one(P.owner, CREATE, [lot, "Limpieza", "mantenimiento", ARCHITECT]);
    assert.equal(project.procedure_track, "registro");
    await tx.as(P.admin, "select app.withdraw_project($1, 'Prueba')", [project.id]);
  });
});

describe("abrir el proyecto es la autorización; el profesional acepta el encargo", () => {
  it("con el correo del contratista: encargo pendiente, carta generada y, al aceptar, avanza", async () => {
    const lot = await freeOwnerLot(tx);
    const project = await tx.one(P.owner, CREATE, [lot, "Casa", "obra_nueva", CONTRACTOR]);
    assert.equal(project.phase, "autorizacion_inicial");

    const owner = (await tx.one(P.owner, STATUS, [project.id])).s;
    assert.equal(owner.status, "pendiente");
    assert.equal(owner.professional_role, "contratista");
    assert.equal(owner.pending_for_me, false);

    const items = (await tx.one(P.contractor, PENDING)).items;
    assert.ok(items.some((item) => item.project_id === project.id && item.role === "contratista"));
    const letter = (await tx.one(P.contractor, LETTER, [project.id])).c;
    assert.equal(letter.owner_name, "Propietario Demo");
    assert.equal(letter.professional_role, "contratista");
    assert.equal(letter.scope, "todo");

    // Nadie más acepta por él.
    await tx.expectError(P.architect, ACCEPT, [project.id, null], "CDE04");
    const accepted = await tx.one(P.contractor, ACCEPT, [project.id, "CODIA-123"]);
    assert.equal(accepted.phase, "anteproyecto");
    const after = (await tx.one(P.owner, STATUS, [project.id])).s;
    assert.equal(after.status, "vigente");
    const member = await tx.one(
      P.admin,
      "select status, can_submit from public.project_members where project_id = $1 and user_id = $2",
      [project.id, P.contractor],
    );
    assert.deepEqual(member, { status: "active", can_submit: true });
    await tx.expectError(P.contractor, ACCEPT, [project.id, null], "CDE04"); // ya no está pendiente
    await tx.as(P.admin, "select app.withdraw_project($1, 'Prueba')", [project.id]);
  });

  it("el arquitecto rechaza el encargo: sale del expediente y se avisa al propietario", async () => {
    const lot = await freeOwnerLot(tx);
    const project = await tx.one(P.owner, CREATE, [lot, "Casa 2", "obra_nueva", ARCHITECT]);
    await tx.as(P.architect, DECLINE, [project.id, "Sin disponibilidad"]);
    const s = (await tx.one(P.owner, STATUS, [project.id])).s;
    assert.equal(s.status, "rechazada");
    const member = await tx.one(
      P.admin,
      "select status from public.project_members where project_id = $1 and user_id = $2",
      [project.id, P.architect],
    );
    assert.equal(member.status, "revoked");
    await tx.as(P.admin, "select app.withdraw_project($1, 'Prueba')", [project.id]);
  });

  it("Administración General ve la carta sin el nombre del propietario (ADR 0012)", async () => {
    const lot = await freeOwnerLot(tx);
    const project = await tx.one(P.owner, CREATE, [lot, "Casa 3", "obra_nueva", ARCHITECT]);
    const letter = (await tx.one(P.admin, LETTER, [project.id])).c;
    assert.equal(letter.owner_name, null);
    assert.equal(letter.property_code.startsWith("DEMO-"), true);
    await tx.as(P.admin, "select app.withdraw_project($1, 'Prueba')", [project.id]);
  });
});

describe("apertura pedida por el arquitecto (propietario analógico)", () => {
  it("el arquitecto pide la apertura; aprobada, entra como arquitecto pendiente", async () => {
    const request = await tx.one(
      P.architect,
      "select * from app.create_contractor_project_request($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [
        "demo-villa-005",
        "Remodelación de la cocina",
        "remodelacion",
        "Propietario Demo",
        "owner.demo@costasur.com",
        null,
        "Estudio Demo",
        null,
        "Cocina y terraza.",
        "3 meses",
      ],
    );
    assert.equal(request.property_reference, "DEMO-VILLA-005");
    const REVIEW = "select * from app.review_contractor_project_request($1, $2, 'approved', null)";
    await tx.as(P.legal, REVIEW, [request.id, "legal"]);
    const done = await tx.one(P.control, REVIEW, [request.id, "control_obras"]);
    assert.equal(done.status, "approved");
    const member = await tx.one(
      P.admin,
      "select membership_role, status from public.project_members where project_id = $1 and user_id = $2",
      [done.project_id, P.architect],
    );
    assert.deepEqual(member, { membership_role: "arquitecto", status: "pending" });
  });
});
