// /api/analitica/normativa (R4.5, migración 0073).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { NormativeAnalytics } from "@cde/shared";
import { P, openHarness, type Harness } from "./projects.harness.js";

let h: Harness;
before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

describe("analítica normativa por la API", () => {
  it("la ven Administración y Gobernanza; nadie más", async () => {
    for (const user of [P.owner, P.contractor, P.control, P.review]) {
      assert.equal((await h.call(user, "GET", "/api/analitica/normativa")).statusCode, 403, user);
    }
    assert.equal((await h.call(P.gobernanza, "GET", "/api/analitica/normativa")).statusCode, 200);
  });

  it("agregados coherentes con el historial sembrado", async () => {
    const res = await h.call(P.admin, "GET", "/api/analitica/normativa");
    assert.equal(res.statusCode, 200);
    const a = res.body as unknown as NormativeAnalytics;
    assert.deepEqual(
      a.sanctions_by_section.map((s) => s.section),
      ["9.1", "9.2", "9.3", "9.4"],
    );
    for (const s of a.sanctions_by_section) {
      assert.equal(s.total, s.saldadas + s.pendientes + s.cargadas);
    }
    assert.deepEqual(
      a.compliance_by_typology.map((t) => t.typology),
      ["T1", "T2", "T3", "T4"],
    );
    const board = a.committee_to_board;
    assert.ok(board.count > 100);
    assert.equal(
      board.buckets.reduce((n, b) => n + b.count, 0),
      board.count,
      "la distribución suma todos los expedientes",
    );
    assert.equal(typeof board.median_days, "number");
    assert.ok(board.median_days! <= board.p75_days!);
    assert.ok(!JSON.stringify(a).includes("@"), "sin correos ni datos de personas");
  });
});
