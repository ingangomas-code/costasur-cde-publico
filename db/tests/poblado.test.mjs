// R1.2 · El CDE nace poblado: 33 sectores reales con propiedades, propietarios, expedientes e
// historial ficticios (db/seed/03_casa_de_campo.sql, generado por generate-casa-de-campo.mjs).
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { URL_OWNER, connect } from "./lib/session.mjs";

let db;
before(async () => {
  db = await connect(URL_OWNER);
});
after(async () => {
  await db?.end();
});

const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
// Inventario generado: UUID c2… (los activos demo DEMO-* son del seed 01).
const VOLUME = "p.id::text ~ '^c2000000'";

describe("inventario por sector", () => {
  it("cada uno de los 33 sectores tiene entre 10 y 30 propiedades (menos si hay pocas casas)", async () => {
    const counts = await rows(
      `select s.id, count(p.id)::int as n
         from kb.sector_rules s left join public.properties p on p.sector_id = s.id and ${VOLUME}
        group by s.id`,
    );
    assert.equal(counts.length, 33);
    for (const c of counts) assert.ok(c.n >= 10 && c.n <= 30, `${c.id}: ${c.n}`);
  });

  it("dentro de cada sector, alrededor del 80 % son villas y el resto solares (en terreno libre)", async () => {
    const ratios = await rows(
      `select p.sector_id, avg((p.build_status = 'villa')::int)::float as villas
         from public.properties p where ${VOLUME} group by 1`,
    );
    for (const r of ratios)
      assert.ok(r.villas >= 0.75 && r.villas <= 0.95, `${r.sector_id}: ${r.villas}`);
  });

  it("los 10 sectores de puntos de villa solo tienen puntos de villa", async () => {
    const mixed = await rows(
      `select s.id, bool_and(p.property_type = 'punto_de_villa') as ok
         from kb.sector_rules s join public.properties p on p.sector_id = s.id and ${VOLUME}
        where s.is_villa_point group by s.id`,
    );
    assert.equal(mixed.length, 10);
    assert.ok(mixed.every((r) => r.ok));
  });

  it("todas las propiedades tienen terreno y ubicación dentro de Casa de Campo", async () => {
    const [r] = await rows(
      `select count(*) filter (where area_m2 is null or lot_front_m is null or sector_id is null)::int as sin_terreno,
              count(*) filter (where latitude not between 18.39 and 18.44
                                  or longitude not between -68.96 and -68.88)::int as fuera
         from public.properties p where ${VOLUME}`,
    );
    assert.deepEqual(r, { sin_terreno: 0, fuera: 0 });
  });
});

describe("propietarios y personas ficticias", () => {
  it("correos .test, ninguno aparece en el selector de persona; algunos tienen varias propiedades", async () => {
    const [r] = await rows(
      `select count(*) filter (where email !~ '\\.test$')::int as reales,
              count(*) filter (where is_demo)::int as demo
         from public.profiles where id::text ~ '^c1'`,
    );
    assert.deepEqual(r, { reales: 0, demo: 0 });
    const [multi] = await rows(
      `select count(*)::int as n from (
         select owner_user_id from public.properties p where ${VOLUME}
         group by 1 having count(*) > 1) t`,
    );
    assert.ok(multi.n > 10, `propietarios con varias propiedades: ${multi.n}`);
  });
});

describe("expedientes", () => {
  it("unos 115 activos repartidos por fase (60 en obra: la cartera de Control de Obras), coherentes con su vía", async () => {
    const phases = await rows(
      `select phase, count(*)::int as n from public.projects
        where id::text ~ '^c3' and phase <> 'archivo' group by 1`,
    );
    const by = Object.fromEntries(phases.map((r) => [r.phase, r.n]));
    const total = Object.values(by).reduce((a, b) => a + b, 0);
    assert.ok(total >= 105 && total <= 125, `activos: ${total}`);
    for (const phase of [
      "autorizacion_inicial",
      "anteproyecto",
      "planos_tecnicos",
      "inicio_obra",
      "obra_activa",
      "cierre",
    ]) {
      assert.ok(by[phase] > 0, phase);
    }
    const [wrong] = await rows(
      `select count(*)::int as n from public.projects
        where (procedure_track = 'registro' and phase in ('anteproyecto', 'planos_tecnicos'))
           or (procedure_track = 'paneles' and phase = 'anteproyecto')`,
    );
    assert.equal(wrong.n, 0);
  });

  it("historial: obras archivadas, traspasos y sanciones saldadas", async () => {
    const [r] = await rows(
      `select (select count(*)::int from public.projects where id::text ~ '^c3' and phase = 'archivo') as archivados,
              (select count(*)::int from public.property_events e join public.properties p on p.id = e.property_id
                where ${VOLUME} and e.event_type = 'ownership_change') as traspasos,
              (select count(*)::int from public.project_enforcement_actions a
                where a.project_id::text ~ '^c3' and a.status = 'resolved') as saldadas`,
    );
    assert.ok(r.archivados > 100, `archivados: ${r.archivados}`);
    assert.ok(r.traspasos > 20, `traspasos: ${r.traspasos}`);
    assert.ok(r.saldadas > 0);
  });

  it("casos sembrados: F-27, punto de villa con área anexa, licencia vencida y reincidencia", async () => {
    const [f27] = await rows(
      `select pr.phase, pr.project_type, p.area_m2::float as area
         from public.projects pr join public.properties p on p.id = pr.property_id
        where p.property_code = 'LOS-LIMONES-F27'`,
    );
    assert.deepEqual(f27, { phase: "anteproyecto", project_type: "remodelacion", area: 1850 });
    const [cases] = await rows(
      `select
         (select count(*)::int from public.projects pr join public.properties p on p.id = pr.property_id
           where pr.project_type = 'anexo' and p.property_type = 'punto_de_villa' and pr.phase <> 'archivo') as anexo_punto,
         (select count(*)::int from public.licenses l join public.projects pr on pr.id = l.project_id
           where pr.phase = 'obra_activa' and l.status in ('issued', 'expired')
             and l.expires_at < current_date) as vencidas,
         (select count(*)::int from (select project_id from public.project_enforcement_actions
           where action_type = 'sancion' group by 1 having count(*) > 1) t) as reincidentes`,
    );
    assert.ok(cases.anexo_punto >= 1);
    assert.ok(cases.vencidas >= 1);
    assert.ok(cases.reincidentes >= 1);
  });
});

describe("ubicación sobre edificaciones reales (Google Open Buildings)", () => {
  const buildings = readFileSync(
    new URL("../seed/data/casa-de-campo-edificaciones.csv", import.meta.url),
    "utf8",
  )
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split(",").map(Number));
  const meters = (lat1, lon1, lat2, lon2) =>
    Math.hypot(
      (lon2 - lon1) * 111_320 * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180),
      (lat2 - lat1) * 111_320,
    );
  const nearest = (lat, lon) =>
    Math.min(...buildings.map(([bLat, bLon]) => meters(lat, lon, bLat, bLon)));

  it("cada villa (generada, demo y F-27) está sobre una edificación: a menos de 1 m de su centroide", async () => {
    const villas = await rows(
      `select property_code, latitude::float as lat, longitude::float as lon
         from public.properties where build_status = 'villa'`,
    );
    const off = villas.filter((v) => nearest(v.lat, v.lon) > 1).map((v) => v.property_code);
    assert.deepEqual(off, []);
  });

  it("cada solar está en terreno libre: ninguna edificación a menos de 25 m", async () => {
    const lots = await rows(
      `select property_code, latitude::float as lat, longitude::float as lon
         from public.properties where build_status = 'solar'`,
    );
    const built = lots.filter((l) => nearest(l.lat, l.lon) < 25).map((l) => l.property_code);
    assert.deepEqual(built, []);
  });
});

describe("trabajo de los departamentos (supervisión)", () => {
  it("cada expediente activo generado tiene responsable en su departamento principal", async () => {
    const [r] = await rows(
      `select count(*)::int as sin_responsable from public.projects pr
        where pr.id::text ~ '^c3' and pr.phase <> 'archivo'
          and not exists (select 1 from public.project_reviewers rv
                          where rv.project_id = pr.id and rv.status = 'active')`,
    );
    assert.equal(r.sin_responsable, 0);
  });

  it("hay revisiones, inspecciones y solicitudes pendientes, y una parte atrasada", async () => {
    await db.query("begin");
    await db.query(
      "select set_config('app.user_id', 'a0000000-0000-4000-8000-000000000001', true)",
    );
    const items = await rows("select kind, overdue from app.department_workload()");
    await db.query("rollback");
    const kinds = new Set(items.map((i) => i.kind));
    assert.deepEqual([...kinds].sort(), ["inspeccion", "revision", "solicitud"]);
    const late = items.filter((i) => i.overdue).length;
    assert.ok(late > 0 && late < items.length, `atrasados ${late} de ${items.length}`);
  });

  it("hay más de 100 documentos generados (demo-files.mjs verifica su sha256 al cargar el seed)", async () => {
    const [r] = await rows(
      "select count(*)::int as n from public.document_versions where document_id::text like 'c4000000-%'",
    );
    assert.ok(r.n > 100);
  });
});
