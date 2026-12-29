// Un solo expediente abierto por propiedad (migraciones 0078 y 0084) y desistir de un trámite.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { DEMO_PROJECT, P, newOwnerProject, openTx } from "./works.helpers.mjs";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

const CREATE = "select * from app.create_project($1, null, $2, $3, 'architect.demo@costasur.com')";
const WITHDRAW = "select * from app.withdraw_project($1, $2)";

describe("un expediente abierto por propiedad (0078, 0084)", () => {
  it("con un expediente abierto no se abre otro, de ningún tipo", async () => {
    const first = await newOwnerProject(tx, "Primera casa");
    const lot = first.property_id;
    for (const type of ["obra_nueva", "paneles_solares", "remodelacion", "mantenimiento"]) {
      await tx.expectError(P.owner, CREATE, [lot, `Otro trámite: ${type}`, type], "CDE01");
    }
  });

  it("la obra activa de la villa 001 bloquea un trámite nuevo y remite a «Solicitudes»", async () => {
    const villa = await tx.one(P.admin, "select property_id from public.projects where id = $1", [
      DEMO_PROJECT,
    ]);
    await tx.db.query("savepoint intento");
    try {
      await tx.as(P.owner, CREATE, [villa.property_id, "Piscina", "paisajismo"]);
      assert.fail("se esperaba el bloqueo");
    } catch (error) {
      if (error.name === "AssertionError") throw error;
      assert.equal(error.code, "CDE01");
      assert.match(error.message, /CDE-DEMO-001 abierto.*Solicitudes/);
    } finally {
      await tx.db.query("rollback to savepoint intento");
    }
  });

  it("desistir: solo el propietario o Administración, con motivo y antes de la obra", async () => {
    const project = await newOwnerProject(tx, "Casa por error");
    await tx.expectError(P.review, WITHDRAW, [project.id, "No la quiero"], "42501");
    await tx.expectError(P.owner, WITHDRAW, [project.id, "  "], "CDE01");
    const row = await tx.one(P.owner, WITHDRAW, [project.id, "Abierta por error"]);
    assert.equal(row.phase, "archivo");
    assert.equal(row.operational_status, "archivada");
    const event = await tx.one(
      P.admin,
      "select comment from public.workflow_events where project_id = $1 and event_type = 'project_withdrawn'",
      [project.id],
    );
    assert.equal(event.comment, "Abierta por error");
    // Ya se puede abrir el trámite correcto sobre la misma propiedad.
    const next = await tx.one(P.owner, CREATE, [
      project.property_id,
      "Casa correcta",
      "obra_nueva",
    ]);
    assert.equal(next.property_id, project.property_id);
  });

  it("con la obra iniciada no se desiste", async () => {
    await tx.expectError(P.owner, WITHDRAW, [DEMO_PROJECT, "Ya no"], "CDE01");
  });
});
