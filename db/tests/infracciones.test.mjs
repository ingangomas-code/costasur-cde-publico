// R3.5 · Catálogo de las 38 infracciones en las sanciones (migración 0068, ADR 0011).
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { URL_OWNER, as, connect } from "./lib/session.mjs";
import { DEMO_PROJECT, P, openTx } from "./works.helpers.mjs";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

const ISSUE = "select * from app.issue_infraction($1, $2, $3, $4, $5)";
const SETTLE = "select * from app.settle_infraction($1, $2)";

describe("catálogo", () => {
  it("38 infracciones con monto de referencia y las reglas del CDE I2–I5", async () => {
    const { rows } = await tx.as(P.control, "select code, unit, cde_note from kb.infractions");
    assert.equal(rows.length, 38);
    const notes = Object.fromEntries(
      rows.filter((r) => r.cde_note).map((r) => [r.code, r.cde_note]),
    );
    assert.match(notes["M-9.3-17"], /sábados no se trabaja/);
    assert.match(notes["M-9.3-18"], /1,83 m/);
    assert.match(notes["M-9.2-14"], /10 cm/);
    assert.match(notes["M-9.1-08"], /por semana/);
    assert.equal(rows.find((r) => r.code === "M-9.1-08").unit, "por_semana");
  });
});

describe("vencida sin saldar: cargada a la cuenta de servicios", () => {
  it("la revisión diaria la marca y avisa al propietario (y no repite)", async () => {
    const db = await connect(URL_OWNER);
    try {
      await db.query("begin");
      const pending = (
        await db.query(
          `update public.project_enforcement_actions
              set settlement = 'pendiente', payment_due = current_date - 1
            where id = (select id from public.project_enforcement_actions
                         where infraction_code is not null and status = 'issued' limit 1)
            returning id`,
        )
      ).rows[0];
      assert.ok(pending, "el seed trae una sanción abierta");
      const first = (await as(db, null, "select app.run_daily_checks() as r")).rows[0].r;
      assert.ok(first.charged >= 1);
      const row = (
        await db.query("select settlement from public.project_enforcement_actions where id = $1", [
          pending.id,
        ])
      ).rows[0];
      assert.equal(row.settlement, "cargada_cuenta");
      const again = (await as(db, null, "select app.run_daily_checks() as r")).rows[0].r;
      assert.equal(again.charged, 0);
    } finally {
      await db.query("rollback");
      await db.end();
    }
  });
});

describe("sanciones del catálogo", () => {
  let first;

  it("solo Control de Obras; infracción del catálogo; destinatario del expediente", async () => {
    await tx.expectError(
      P.owner,
      ISSUE,
      [DEMO_PROJECT, "M-9.3-17", P.contractor, null, null],
      "42501",
    );
    await tx.expectError(
      P.control,
      ISSUE,
      [DEMO_PROJECT, "M-0", P.contractor, null, null],
      "22023",
    );
    await tx.expectError(
      P.control,
      ISSUE,
      [DEMO_PROJECT, "M-9.3-17", P.owner, null, null],
      "CDE01",
    );
    await tx.expectError(
      P.control,
      ISSUE,
      [DEMO_PROJECT, "M-9.1-08", P.contractor, null, null],
      "CDE01",
    );
    await tx.expectError(
      P.control,
      ISSUE,
      [DEMO_PROJECT, "M-9.1-08", P.contractor, 1.5, null],
      "CDE01",
    );
  });

  it("monto de referencia, plazo de 5 días hábiles y reincidencia ×2", async () => {
    first = await tx.one(P.control, ISSUE, [
      DEMO_PROJECT,
      "M-9.3-17",
      P.contractor,
      7,
      "Trabajando un sábado.",
    ]);
    assert.equal(first.status, "issued");
    assert.equal(Number(first.quantity), 1, "una infracción fija ignora la cantidad");
    assert.equal(Number(first.reference_amount_usd), 1500);
    assert.equal(first.occurrence, 1);
    assert.equal(first.settlement, "pendiente");
    // 5 días hábiles: entre 5 y 9 días naturales y nunca en fin de semana.
    const due = await tx.one(
      P.control,
      `select payment_due - current_date as days, extract(isodow from payment_due)::int as dow
         from public.project_enforcement_actions where id = $1`,
      [first.id],
    );
    assert.ok(due.days >= 5 && due.days <= 9, `plazo de ${due.days} días`);
    assert.ok(due.dow < 6);
    const second = await tx.one(P.control, ISSUE, [
      DEMO_PROJECT,
      "M-9.3-17",
      P.contractor,
      null,
      null,
    ]);
    assert.equal(second.occurrence, 2);
    assert.equal(Number(second.reference_amount_usd), 3000, "reincidencia ×2");
    const weeks = await tx.one(P.control, ISSUE, [DEMO_PROJECT, "M-9.1-08", P.contractor, 3, null]);
    assert.equal(Number(weeks.reference_amount_usd), 3000, "1 000 USD por semana (I3)");
    const area = await tx.one(P.control, ISSUE, [
      DEMO_PROJECT,
      "M-9.2-16",
      P.contractor,
      12.5,
      null,
    ]);
    assert.equal(Number(area.reference_amount_usd), 6250, "500 USD por m²");
  });

  it("el destinatario la ve y la responde; Control registra que se saldó", async () => {
    const mine = await tx.as(
      P.contractor,
      "select id from public.project_enforcement_actions where id = $1",
      [first.id],
    );
    assert.equal(mine.rows.length, 1);
    await tx.as(
      P.contractor,
      "select app.set_enforcement_status($1, 'responded', 'Era una emergencia')",
      [first.id],
    );
    await tx.expectError(P.contractor, SETTLE, [first.id, null], "42501");
    const paid = await tx.one(P.control, SETTLE, [first.id, "Recibo 0042"]);
    assert.equal(paid.settlement, "saldada");
    await tx.expectError(P.control, SETTLE, [first.id, null], "CDE01");
  });

  it("una amonestación sin catálogo no tiene pago", async () => {
    const plain = await tx.one(
      P.control,
      "select * from app.create_enforcement_action($1, 'amonestacion', 'Aviso de orden', 'Ordenar el área', $2)",
      [DEMO_PROJECT, P.contractor],
    );
    await tx.expectError(P.control, SETTLE, [plain.id, null], "CDE01");
  });
});
