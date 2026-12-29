// R1.0 · Base de conocimiento normativa (esquema kb, ADR 0008).
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { PERSONAS as P } from "./fixtures/personas.mjs";
import { URL_APP, as, attempt, connect } from "./lib/session.mjs";

let db;
before(async () => {
  db = await connect(URL_APP);
  await db.query("begin");
});
after(async () => {
  await db?.query("rollback");
  await db?.end();
});

const count = async (table) =>
  Number((await as(db, P.propietario, `select count(*) as n from kb.${table}`)).rows[0].n);

describe("contenido de kb", () => {
  it("33 sectores en 4 tipologías (17 / 13 / 2 / 1) y 10 puntos de villa", async () => {
    assert.equal(await count("sector_rules"), 33);
    const { rows } = await as(
      db,
      P.propietario,
      "select typology, count(*)::int as n from kb.sector_rules group by 1 order by 1",
    );
    assert.deepEqual(
      rows.map((r) => [r.typology, r.n]),
      [
        ["T1", 17],
        ["T2", 13],
        ["T3", 2],
        ["T4", 1],
      ],
    );
    const villa = await as(
      db,
      P.propietario,
      "select count(*)::int as n from kb.sector_rules where is_villa_point",
    );
    assert.equal(villa.rows[0].n, 10);
  });

  it("38 infracciones, 4 reglas de solares múltiples y 2 documentos con texto", async () => {
    assert.equal(await count("infractions"), 38);
    assert.equal(await count("multi_lot_rules"), 4);
    const { rows } = await as(
      db,
      P.propietario,
      "select document_code, count(*)::int as n from kb.norm_fragments group by 1 order by 1",
    );
    assert.equal(rows.length, 2);
    assert.ok(rows.every((r) => r.n > 10));
  });

  it("el Manual 2026 prevalece", async () => {
    const { rows } = await as(
      db,
      P.propietario,
      "select code from kb.norm_documents where prevails",
    );
    assert.deepEqual(
      rows.map((r) => r.code),
      ["CSD-PLD-POL-01.02"],
    );
  });
});

describe("acceso a kb", () => {
  it("sin sesión no se lee nada", async () => {
    const r = await as(db, null, "select count(*)::int as n from kb.sector_rules");
    assert.equal(r.rows[0].n, 0);
  });

  it("cde_app no puede escribir aunque sea administrador", async () => {
    const r = await attempt(
      db,
      P.admin_general,
      "update kb.density_rules set value = 99 where key = 'ocupacion_max_pct'",
    );
    assert.equal(r.ok, false);
    assert.equal(r.code, "42501");
  });
});

describe("búsqueda de texto completo", () => {
  it("«cerco perimetral» encuentra el Manual 2026 §7.3 primero y también los Convenios", async () => {
    const { rows } = await as(
      db,
      P.arquitecto,
      `select f.document_code, f.section
         from kb.norm_fragments f join kb.norm_documents d on d.code = f.document_code
        where f.tsv @@ websearch_to_tsquery('spanish', kb.unaccent_i($1))
        order by d.prevails desc,
                 ts_rank(f.tsv, websearch_to_tsquery('spanish', kb.unaccent_i($1))) desc`,
      ["cerco perimetral"],
    );
    // Como la API: lo que prevalece (Manual 2026) primero; los Convenios también aparecen.
    assert.deepEqual(rows[0], { document_code: "CSD-PLD-POL-01.02", section: "7.3" });
    assert.ok(rows.some((r) => r.document_code === "CONVENIOS-2013"));
  });
});

describe("app.evaluate_density (caso ficticio Los Limones F-27)", () => {
  const evaluate = (userId, args) =>
    as(db, userId, "select * from app.evaluate_density($1, $2, $3, $4, $5, $6)", args);

  it("construcción total 47,8 % avisa; el resto cumple", async () => {
    const { rows } = await evaluate(P.arquitecto, [1850, 520, 885, 970, 360, 1]);
    const result = Object.fromEntries(rows.map((r) => [r.rule, r.result]));
    assert.deepEqual(result, {
      ocupacion: "cumple",
      construccion_max: "aviso",
      construccion_min: "cumple",
      area_verde: "cumple",
      rodamiento: "cumple",
    });
    assert.equal(Number(rows.find((r) => r.rule === "construccion_max").pct), 47.8);
  });

  it("los datos que faltan se marcan, no se inventan", async () => {
    const { rows } = await evaluate(P.arquitecto, [1850, 520, 885, null, null, 1]);
    const result = Object.fromEntries(rows.map((r) => [r.rule, r.result]));
    assert.equal(result.area_verde, "falta_dato");
    assert.equal(result.rodamiento, "falta_dato");
  });

  it("con 2 solares unidos los límites bajan (25 % ocupación, 35 % construcción)", async () => {
    const { rows } = await evaluate(P.arquitecto, [3700, 900, 1250, null, null, 2]);
    const byRule = Object.fromEntries(rows.map((r) => [r.rule, r]));
    assert.equal(Number(byRule.ocupacion.limit_pct), 25);
    assert.equal(Number(byRule.construccion_max.limit_pct), 35);
    assert.equal(byRule.construccion_max.result, "cumple");
  });

  it("exige sesión y un área de solar positiva", async () => {
    const none = await attempt(db, null, "select * from app.evaluate_density(1850, 1, 1)");
    assert.equal(none.code, "42501");
    const zero = await attempt(db, P.arquitecto, "select * from app.evaluate_density(0, 1, 1)");
    assert.equal(zero.code, "22023");
  });
});
