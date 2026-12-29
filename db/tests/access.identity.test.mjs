// Identidad y privacidad que la matriz por persona no cubre por sí sola:
//   * sin sesión, con un perfil pendiente o con una persona suspendida no se ve nada;
//   * el propietario no ve ni recibe nada interno (PRD §7.1).
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { ACCESS_MATRIX } from "./fixtures/access-matrix.mjs";
import { PENDIENTE, PERSONAS as P, PROYECTOS, VERSIONES } from "./fixtures/personas.mjs";
import { URL_APP, as, connect, inSavepoint } from "./lib/session.mjs";

const TABLES = Object.entries(ACCESS_MATRIX)
  .filter(([, table]) => !table.sinAcceso)
  .map(([name]) => name);

let db;
before(async () => {
  db = await connect(URL_APP);
  await db.query("begin");
});
after(async () => {
  await db?.query("rollback");
  await db?.end();
});

/** Tablas (salvo el catálogo de departamentos) en las que la persona ve alguna fila. */
async function visibleTables(userId) {
  const seen = [];
  for (const name of TABLES.filter((t) => t !== "departments")) {
    const { rows } = await as(db, userId, `select count(*)::int as n from public."${name}"`);
    if (rows[0].n > 0) seen.push(`${name}: ${rows[0].n}`);
  }
  return seen;
}

describe("sin identidad válida no se ve nada", () => {
  it("sin sesión", async () => {
    assert.deepEqual(await visibleTables(null), []);
  });

  it("perfil pendiente de alta [0010]", async () => {
    assert.deepEqual(await visibleTables(PENDIENTE), []);
  });

  for (const persona of ["arquitecto", "contratista", "propietario", "control_obras"]) {
    it(`${persona} suspendido pierde todo acceso, aunque conserve roles y membresías [0010]`, () =>
      inSavepoint(db, async () => {
        await as(
          db,
          P.gobernanza,
          "update public.profiles set status = 'suspended' where id = $1",
          [P[persona]],
        );
        assert.deepEqual(await visibleTables(P[persona]), []);
      }));
  }
});

describe("privacidad del propietario (PRD §7.1)", () => {
  it("no ve revisiones, solicitudes, inspecciones, bitácora, incidencias ni auditoría", async () => {
    for (const name of [
      "reviews",
      "contractor_requests",
      "inspections",
      "logbook_entries",
      "incidents",
      "audit_events",
      "property_events",
    ]) {
      const { rows } = await as(
        db,
        P.propietario,
        `select count(*)::int as n from public."${name}"`,
      );
      assert.equal(rows[0].n, 0, name);
    }
  });

  it("no ve eventos internos ni anotaciones internas", async () => {
    const events = await as(
      db,
      P.propietario,
      "select count(*)::int as n from public.workflow_events where not visible_to_owner",
    );
    assert.equal(events.rows[0].n, 0);
    const notes = await as(
      db,
      P.propietario,
      "select count(*)::int as n from public.document_annotations where visibility <> 'published'",
    );
    assert.equal(notes.rows[0].n, 0);
  });

  it("no recibe notificaciones de revisiones internas, ni del seed ni de una nueva [0010]", () =>
    inSavepoint(db, async () => {
      await as(
        db,
        P.electrica,
        "select app.submit_workflow_review($1,$2,'planos_tecnicos','devuelto','x')",
        [PROYECTOS.P2, VERSIONES.p2Electrico],
      );
      const owner = await as(
        db,
        P.propietario,
        "select count(*)::int as n from public.notifications where notification_type = 'review_decision'",
      );
      assert.equal(owner.rows[0].n, 0);
      const architect = await as(
        db,
        P.arquitecto,
        "select count(*)::int as n from public.notifications where notification_type = 'review_decision' and project_id = $1",
        [PROYECTOS.P2],
      );
      assert.ok(architect.rows[0].n > 0, "el resto del equipo sí recibe la notificación");
    }));

  it("sí ve sus activos, sus expedientes, lo autorizado y sus licencias", async () => {
    const { rows } = await as(
      db,
      P.propietario,
      // Solo filas del seed: las pruebas de API confirman datos propios en la misma base.
      `select (select count(*)::int from public.properties where property_code like 'DEMO-%') as properties,
              (select count(*)::int from public.projects where id::text like 'b0000000-%') as projects,
              (select count(*)::int from public.documents where id::text like 'c0000000-%') as documents,
              (select count(*)::int from public.licenses where license_number = 'COSTASUR-LIC-0001') as licenses`,
    );
    // Seis documentos publicados, el Formulario de Entrega y la Carta del Directorio de CDE-DEMO-002.
    // Cinco activos demo: dos villas con expediente y una villa y dos solares libres.
    assert.deepEqual(rows[0], { properties: 5, projects: 2, documents: 8, licenses: 1 });
  });
});
