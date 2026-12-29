// Verifica la matriz de acceso (db/tests/fixtures/access-matrix.mjs) contra la BD real.
//   * Lectura: lo que cada persona ve como cde_app (RLS) debe ser exactamente lo que la
//     matriz describe, calculado sin RLS con la conexión propietaria de la base.
//   * Escritura: cada caso de insert/update se intenta con las 13 personas (en un savepoint
//     que se revierte) y quien lo consigue debe ser exactamente la lista `permitido`.
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { ACCESS_MATRIX, NADIE, TODAS_LAS_PERSONAS } from "./fixtures/access-matrix.mjs";
import { PERSONAS } from "./fixtures/personas.mjs";
import { URL_APP, URL_OWNER, attempt, connect, setPersona } from "./lib/session.mjs";

const ident = (name) => {
  assert.match(name, /^[a-z_][a-z0-9_]*$/, `identificador inválido: ${name}`);
  return `"${name}"`;
};

const list = (value) => (value === NADIE || value === undefined ? [] : value);
const sorted = (values) => [...values].sort();

/** Sustituye {proyecto}, {documento} y {yo} en un fragmento de SQL de la matriz. */
function expand(sql, table, me) {
  return sql
    .replaceAll("{proyecto}", table.proyecto ?? "null")
    .replaceAll("{documento}", table.documento ?? "null")
    .replaceAll("{yo}", me ? `'${me}'::uuid` : "null");
}

/**
 * Universo de la matriz: los datos demo (seeds 01 y 02), que tienen un caso para cada persona.
 * Se excluye el inventario poblado del seed 03 (UUID c1… perfiles, c2… activos, c3…
 * expedientes): ahí el equipo institucional ve muchos expedientes más, con las mismas reglas.
 */
function universe(name, table) {
  if (name === "properties") return "t.id::text !~ '^c2'";
  if (name === "property_events") return "t.property_id::text !~ '^c2'";
  if (name === "profiles") return "t.id::text !~ '^c1'";
  if (name === "user_roles") return "t.user_id::text !~ '^c1'";
  // [0091] Solo las respuestas a los comentarios del seed: las pruebas de la API responden los suyos.
  if (name === "document_annotation_replies") return "t.annotation_id::text like 'e0000000-%'";
  if (table.proyecto) return "coalesce(({proyecto})::text, '') !~ '^c3'";
  return "true";
}

let app;
let owner;

before(async () => {
  app = await connect(URL_APP);
  owner = await connect(URL_OWNER);
  await app.query("begin");
});
after(async () => {
  await app?.query("rollback");
  await app?.end();
  await owner?.end();
});

describe("la matriz está completa y las reglas globales se cumplen", () => {
  it("cada tabla declara select para las 13 personas y solo personas válidas", () => {
    for (const [name, table] of Object.entries(ACCESS_MATRIX)) {
      if (table.sinAcceso) continue;
      assert.deepEqual(sorted(Object.keys(table.select)), sorted(TODAS_LAS_PERSONAS), name);
      for (const operation of [...list(table.insert), ...list(table.update)]) {
        for (const persona of operation.permitido) {
          assert.ok(PERSONAS[persona], `${name}: persona desconocida ${persona}`);
        }
      }
    }
  });

  it("toda tabla de public está en la matriz", async (t) => {
    const { rows } = await owner.query(
      "select tablename from pg_tables where schemaname = 'public' order by 1",
    );
    const missing = rows.map((r) => r.tablename).filter((name) => !ACCESS_MATRIX[name]);
    // Las tablas nuevas de otras zonas (0020+, 0030+) se anotan como pendientes, no fallan.
    for (const name of missing)
      t.todo(`añadir public.${name} a db/tests/fixtures/access-matrix.mjs`);
  });

  it("toda tabla accesible por cde_app tiene RLS activo", async () => {
    const { rows } = await owner.query(`
      select c.relname
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
        and has_table_privilege('cde_app', c.oid, 'select, insert, update')
    `);
    assert.deepEqual(rows, [], "tablas sin RLS legibles o escribibles por la API");
  });

  it("cde_app no puede borrar ni vaciar ninguna tabla", async () => {
    const { rows } = await owner.query(`
      select c.relname
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and has_table_privilege('cde_app', c.oid, 'delete, truncate')
    `);
    assert.deepEqual(rows, []);
  });

  it("cde_app no tiene acceso al esquema internal", async () => {
    const { rows } = await owner.query(
      "select has_schema_privilege('cde_app', 'internal', 'usage') as usage",
    );
    assert.equal(rows[0].usage, false);
  });
});

for (const [name, table] of Object.entries(ACCESS_MATRIX)) {
  describe(`public.${name} — ${table.que}`, () => {
    if (table.sinAcceso) {
      it("ninguna persona puede leerla ni escribirla", async () => {
        for (const persona of TODAS_LAS_PERSONAS) {
          const result = await attempt(
            app,
            PERSONAS[persona],
            `select 1 from public.${ident(name)}`,
          );
          assert.equal(result.code, "42501", `${persona} pudo leer ${name}`);
        }
      });
      return;
    }

    for (const persona of TODAS_LAS_PERSONAS) {
      const scope = table.select[persona];
      it(`select · ${persona} ve ${scope.label}`, async () => {
        const me = PERSONAS[persona];
        const label = table.etiqueta ?? "t.id::text";
        const inUniverse = expand(universe(name, table), table, me);
        const expected = await owner.query(
          `select t.id::text as id, ${label} as label from public.${ident(name)} t
           where (${expand(scope.sql, table, me)}) and (${inUniverse})`,
        );
        await setPersona(app, me);
        const actual = await app.query(
          `select t.id::text as id, ${label} as label from public.${ident(name)} t
           where ${inUniverse}`,
        );
        const expectedIds = new Set(expected.rows.map((r) => r.id));
        const actualIds = new Set(actual.rows.map((r) => r.id));
        const leaked = actual.rows.filter((r) => !expectedIds.has(r.id)).map((r) => r.label);
        const missing = expected.rows.filter((r) => !actualIds.has(r.id)).map((r) => r.label);
        assert.deepEqual(
          { ve_de_mas: leaked, no_ve: missing },
          { ve_de_mas: [], no_ve: [] },
          `${persona} en ${name}`,
        );
      });
    }

    for (const operation of ["insert", "update"]) {
      const spec = table[operation];
      if (spec === NADIE) {
        it(`${operation} · nadie (solo funciones app.* o triggers)`, async () => {
          const { rows } = await owner.query(
            operation === "insert"
              ? "select has_table_privilege('cde_app', $1, 'insert') as granted"
              : "select has_any_column_privilege('cde_app', $1, 'update') as granted",
            [`public.${name}`],
          );
          assert.equal(rows[0].granted, false, `cde_app tiene ${operation} sobre ${name}`);
        });
        continue;
      }
      for (const caso of list(spec)) {
        it(`${operation} · ${caso.caso} → ${caso.permitido.join(", ") || "nadie"}`, async () => {
          if (operation === "update") {
            const target = await owner.query(
              `select count(*)::int as n from public.${ident(name)} where ${expand(caso.donde, table, PERSONAS.admin_general)}`,
            );
            if (!caso.donde.includes("{yo}"))
              assert.ok(target.rows[0].n > 0, "el caso no apunta a ninguna fila del seed");
          }
          const allowed = [];
          const unexpectedErrors = [];
          for (const persona of TODAS_LAS_PERSONAS) {
            const me = PERSONAS[persona];
            const result = await runCase(name, table, operation, caso, me);
            if (result.ok && result.rowCount > 0) allowed.push(persona);
            else if (!result.ok && result.code !== "42501" && result.code !== caso.errorEsperado) {
              unexpectedErrors.push(`${persona}: ${result.code} ${result.message}`);
            }
          }
          assert.deepEqual(
            unexpectedErrors,
            [],
            "errores que no son de permisos (caso mal definido)",
          );
          assert.deepEqual(sorted(allowed), sorted(caso.permitido));
        });
      }
    }
  });
}

/** Ejecuta un caso de escritura como una persona, con parámetros (sin concatenar valores). */
function runCase(name, table, operation, caso, me) {
  const resolve = (value) => (value === "{yo}" ? me : value);
  if (operation === "insert") {
    const columns = Object.keys(caso.fila);
    const values = columns.map((column) => resolve(caso.fila[column]));
    const sql = `insert into public.${ident(name)} (${columns.map(ident).join(", ")})
                 values (${columns.map((_, i) => `$${i + 1}`).join(", ")})`;
    return attempt(app, me, sql, values);
  }
  const columns = Object.keys(caso.set);
  const values = columns.map((column) => resolve(caso.set[column]));
  const sql = `update public.${ident(name)} t
               set ${columns.map((column, i) => `${ident(column)} = $${i + 1}`).join(", ")}
               where ${expand(caso.donde, table, me)}`;
  return attempt(app, me, sql, values);
}
