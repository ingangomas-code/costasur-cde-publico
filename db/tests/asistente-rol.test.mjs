// Asistente por rol (migración 0075): la cola de trabajo es la del departamento de quien pregunta
// y la supervisión agregada es solo de Administración y Gobernanza. Requiere: npm run db:reset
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

const QUEUE = "select department_slug, responsible_name from app.my_workload()";

describe("asistente por rol (0075)", () => {
  it("my_workload: cada departamento ve solo su cola; las personas externas, nada", async () => {
    const arquitectura = (await tx.as(P.review, QUEUE)).rows;
    assert.ok(arquitectura.length > 0, "Arquitectura tiene trabajo en el seed");
    assert.ok(arquitectura.every((r) => r.department_slug === "arquitectura"));
    const electrica = (await tx.as(P.electrica, QUEUE)).rows;
    assert.ok(electrica.every((r) => r.department_slug === "electrica"));
    for (const user of [P.owner, P.architect, P.contractor]) {
      assert.equal((await tx.as(user, QUEUE)).rows.length, 0, `${user} sin cola interna`);
    }
  });

  it("my_workload coincide con lo que supervisa Administración para ese departamento", async () => {
    const admin = (
      await tx.as(
        P.admin,
        "select count(*)::int as n from app.department_workload() where department_slug = 'arquitectura'",
      )
    ).rows[0].n;
    const own = (await tx.as(P.review, "select count(*)::int as n from app.my_workload()")).rows[0]
      .n;
    assert.equal(own, admin);
  });

  it("supervisión agregada: Administración y Gobernanza sí; el resto no", async () => {
    const SUMMARY = "select * from app.department_workload_summary()";
    for (const user of [P.admin, P.gobernanza]) {
      const rows = (await tx.as(user, SUMMARY)).rows;
      assert.ok(rows.length > 0);
      assert.deepEqual(Object.keys(rows[0]).sort(), [
        "department_name",
        "oldest_days",
        "overdue",
        "pending",
      ]);
    }
    for (const user of [P.owner, P.architect, P.contractor, P.review, P.control]) {
      await tx.expectError(user, SUMMARY, [], "42501");
    }
  });

  it("el detalle interno de los departamentos no se abre a quien no es de Costasur", async () => {
    await tx.expectError(P.owner, "select * from internal.department_workload_all()", [], "42501");
  });
});
