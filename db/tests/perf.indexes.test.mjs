// Rendimiento (migración 0040): índices de los listados, índice en toda clave foránea y
// planes de consulta con volumen. El volumen se carga en una transacción que se revierte.
// La medición completa (antes/después, en ms) está en `npm run db:perf`.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { connect, URL_OWNER } from "./lib/session.mjs";
import {
  explainAs,
  LISTINGS,
  loadVolume,
  PERSONA,
  perfMigrationIndexes,
  sampleProject,
  TEST_VOLUME,
} from "./perf.helpers.mjs";

const EXPECTED = {
  projects_created_idx: "projects USING btree (created_at DESC, id DESC)",
  documents_project_created_idx: "documents USING btree (project_id, created_at DESC, id DESC)",
  contractor_requests_created_idx: "contractor_requests USING btree (created_at DESC, id DESC)",
  contractor_requests_status_created_idx:
    "contractor_requests USING btree (status, created_at DESC, id DESC)",
  contractor_requests_project_created_idx:
    "contractor_requests USING btree (project_id, created_at DESC, id DESC)",
  notifications_user_created_idx: "notifications USING btree (user_id, created_at DESC, id DESC)",
  calendar_activities_window_idx: "calendar_activities USING btree (ends_at, starts_at)",
};

let db;

before(async () => {
  db = await connect(URL_OWNER);
});

after(async () => {
  await db.end();
});

describe("índices de la migración 0040", () => {
  it("existen los índices de los listados, con su orden", async () => {
    const { rows } = await db.query(
      "select indexname, indexdef from pg_indexes where schemaname = 'public'",
    );
    const defs = new Map(rows.map((row) => [row.indexname, row.indexdef]));
    for (const [name, definition] of Object.entries(EXPECTED)) {
      assert.ok(defs.has(name), `falta ${name}`);
      assert.ok(defs.get(name).endsWith(`ON public.${definition}`), `${name}: ${defs.get(name)}`);
    }
  });

  it("el informe de rendimiento conoce todos los índices de 0040", () => {
    const names = perfMigrationIndexes(new URL("../migrations/", import.meta.url));
    for (const name of Object.keys(EXPECTED)) assert.ok(names.includes(name), name);
    assert.ok(names.length >= 30);
  });

  it("toda clave foránea de public tiene un índice que empieza por sus columnas", async () => {
    const { rows } = await db.query(`
      select c.conrelid::regclass::text as tabla, c.conname as restriccion
      from pg_constraint c
      where c.contype = 'f'
        and c.connamespace = 'public'::regnamespace
        and not exists (
          select 1 from pg_index i
          where i.indrelid = c.conrelid
            and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] @> c.conkey
            and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] <@ c.conkey
        )
      order by 1, 2`);
    assert.deepEqual(rows, [], "claves foráneas sin índice (docs/ENGINEERING.md §4)");
  });
});

describe("planes con volumen (RLS activo, rol cde_app)", () => {
  let ctx;

  before(async () => {
    await db.query("begin");
    await loadVolume(db, TEST_VOLUME);
    ctx = { projectId: await sampleProject(db) };
  });

  after(async () => {
    await db.query("rollback");
  });

  const plan = (who, key) =>
    explainAs(
      db,
      PERSONA[who],
      LISTINGS.find((listing) => listing.key === key),
      ctx,
      { analyze: false },
    );

  it("expedientes: recorre projects_created_idx en orden (sin ordenar todo)", async () => {
    for (const who of ["admin", "control"]) {
      const { indexes } = await plan(who, "expedientes");
      assert.ok(indexes.includes("projects_created_idx"), `${who}: ${indexes}`);
    }
  });

  it("documentos del expediente: documents_project_created_idx", async () => {
    const { indexes } = await plan("admin", "documentos");
    assert.ok(indexes.includes("documents_project_created_idx"), String(indexes));
  });

  it("bandeja de Control filtrada por estado: contractor_requests_status_created_idx", async () => {
    const { indexes } = await plan("control", "bandeja");
    assert.ok(indexes.includes("contractor_requests_status_created_idx"), String(indexes));
  });

  it("notificaciones (todas): notifications_user_created_idx", async () => {
    const { indexes } = await plan("control", "notificaciones");
    assert.ok(indexes.includes("notifications_user_created_idx"), String(indexes));
  });

  it("calendario: usa un índice de rango (nunca un recorrido completo)", async () => {
    const { indexes } = await plan("control", "calendario");
    assert.ok(
      indexes.some((name) => name.startsWith("calendar_activities_")),
      `calendario sin índice: ${indexes}`,
    );
  });

  it("las consultas medidas devuelven filas bajo RLS (el volumen es visible)", async () => {
    await db.query("savepoint visible");
    try {
      await db.query("set local role cde_app");
      await db.query("select set_config('app.user_id', $1, true)", [PERSONA.control]);
      const listing = LISTINGS.find((item) => item.key === "expedientes");
      const { rowCount } = await db.query(listing.sql, listing.params(ctx));
      assert.equal(rowCount, 51);
    } finally {
      await db.query("rollback to savepoint visible");
    }
  });
});
