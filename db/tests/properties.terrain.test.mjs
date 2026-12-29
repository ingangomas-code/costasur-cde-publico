// R1.1 · Tenencia, estatus solar → villa y datos del terreno (migración 0051).
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { PERSONAS as P } from "./fixtures/personas.mjs";
import { URL_APP, as, attempt, connect, inSavepoint } from "./lib/session.mjs";

let db;
before(async () => {
  db = await connect(URL_APP);
  await db.query("begin");
});
after(async () => {
  await db?.query("rollback");
  await db?.end();
});

const idOf = async (code) =>
  (
    await as(db, P.admin_general, "select id from public.properties where property_code = $1", [
      code,
    ])
  ).rows[0].id;

describe("tenencia y estatus migrados", () => {
  it("las villas demo son solares con estatus villa; los lotes, solares sin construir", async () => {
    const { rows } = await as(
      db,
      P.admin_general,
      `select property_type, build_status, count(*)::int as n
         from public.properties where property_code like 'DEMO-%'
        group by 1, 2 order by 2`,
    );
    assert.deepEqual(
      rows.map((r) => [r.property_type, r.build_status, r.n]),
      [
        ["solar", "solar", 5],
        ["solar", "villa", 5],
      ],
    );
  });

  it("todos los activos demo tienen un sector normativo", async () => {
    const { rows } = await as(
      db,
      P.admin_general,
      "select count(*)::int as n from public.properties where sector_id is null",
    );
    assert.equal(rows[0].n, 0);
  });
});

describe("app.property_setbacks", () => {
  it("toma los retiros del sector y multiplica el lateral por los solares unidos", async () => {
    const id = await idOf("DEMO-VILLA-003"); // Los Mangos: 6 / 6 / 5
    await inSavepoint(db, async () => {
      const one = await as(db, P.mensura, "select * from app.property_setbacks($1)", [id]);
      assert.deepEqual(
        [Number(one.rows[0].front_m), Number(one.rows[0].side_m), one.rows[0].source],
        [6, 5, "sector"],
      );
      await as(db, P.mensura, "select app.set_property_terrain($1, $2::jsonb)", [
        id,
        JSON.stringify({ merged_lots: 2 }),
      ]);
      const two = await as(db, P.mensura, "select * from app.property_setbacks($1)", [id]);
      assert.equal(Number(two.rows[0].side_m), 7.5);
    });
  });
});

describe("app.set_property_terrain", () => {
  it("Mensura corrige el terreno y el sector arrastra su nombre; queda en el historial", async () => {
    const id = await idOf("DEMO-LOTE-008");
    await inSavepoint(db, async () => {
      const patch = { sector_id: "los-limones", lot_front_m: 30, adjacent_to: "golf" };
      const { rows } = await as(db, P.mensura, "select * from app.set_property_terrain($1, $2)", [
        id,
        JSON.stringify(patch),
      ]);
      assert.equal(rows[0].sector, "Los Limones");
      assert.equal(rows[0].adjacent_to, "golf");
      const events = await as(
        db,
        P.admin_general,
        "select event_type from public.property_events where property_id = $1 order by created_at desc limit 1",
        [id],
      );
      assert.equal(events.rows[0].event_type, "metadata_correction");
    });
  });

  it("el propietario y el arquitecto no pueden; un campo ajeno al terreno se rechaza", async () => {
    const id = await idOf("DEMO-LOTE-006");
    for (const persona of [P.propietario, P.arquitecto]) {
      const r = await attempt(db, persona, "select app.set_property_terrain($1, $2)", [
        id,
        JSON.stringify({ lot_front_m: 20 }),
      ]);
      assert.equal(r.code, "42501");
    }
    const r = await attempt(db, P.mensura, "select app.set_property_terrain($1, $2)", [
      id,
      JSON.stringify({ owner_user_id: P.mensura }),
    ]);
    assert.equal(r.code, "22023");
  });

  it("un sector inexistente viola la referencia a kb", async () => {
    const id = await idOf("DEMO-LOTE-006");
    const r = await attempt(db, P.mensura, "select app.set_property_terrain($1, $2)", [
      id,
      JSON.stringify({ sector_id: "no-existe" }),
    ]);
    assert.equal(r.code, "23503");
  });
});

describe("app.set_property_build_status", () => {
  it("Control de Obras pasa un solar a villa con motivo; queda como status_change", async () => {
    const id = await idOf("DEMO-LOTE-007");
    await inSavepoint(db, async () => {
      const { rows } = await as(
        db,
        P.control_obras,
        "select * from app.set_property_build_status($1, 'villa', $2)",
        [id, "Acta de terminación firmada"],
      );
      assert.equal(rows[0].build_status, "villa");
      const events = await as(
        db,
        P.admin_general,
        "select event_type, comment from public.property_events where property_id = $1 order by created_at, event_type",
        [id],
      );
      const types = events.rows.map((e) => e.event_type);
      assert.ok(types.includes("status_change"));
      assert.equal(
        events.rows.find((e) => e.event_type === "status_reason").comment,
        "Acta de terminación firmada",
      );
    });
  });

  it("exige rol, motivo y un estatus distinto del actual", async () => {
    const id = await idOf("DEMO-LOTE-007");
    const denied = await attempt(
      db,
      P.arquitecto,
      "select app.set_property_build_status($1, 'villa', 'motivo largo')",
      [id],
    );
    assert.equal(denied.code, "42501");
    const short = await attempt(
      db,
      P.control_obras,
      "select app.set_property_build_status($1, 'villa', 'x')",
      [id],
    );
    assert.equal(short.code, "22023");
    const same = await attempt(
      db,
      P.control_obras,
      "select app.set_property_build_status($1, 'solar', 'sigue sin construir')",
      [id],
    );
    assert.equal(same.code, "CDE01");
  });
});
