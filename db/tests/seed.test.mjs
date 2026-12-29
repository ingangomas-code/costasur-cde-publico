// El seed demo (01 + 02) deja la base y storage/ coherentes y con trabajo para cada persona.
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { buildPdf, demoVersions, sha256, storageDir } from "../scripts/demo-files.mjs";
import {
  DOCUMENTOS,
  PENDIENTE,
  PERSONAS as P,
  PROYECTOS,
  VERSIONES,
} from "./fixtures/personas.mjs";
import { URL_OWNER, connect } from "./lib/session.mjs";

let db;
let versions;
before(async () => {
  db = await connect(URL_OWNER);
  // Solo los documentos del seed 02; los del inventario poblado (seed 03, documentos c4…)
  // tienen sus propias pruebas en poblado.test.mjs.
  versions = (await demoVersions(db)).filter((v) => !v.documentId.startsWith("c4000000"));
});
after(() => db?.end());

const scalar = async (sql, params = []) => Object.values((await db.query(sql, params)).rows[0])[0];

describe("documentos demo en disco", () => {
  it("hay 26 versiones demo de 25 documentos", () => {
    // [0087] Nueve más en CDE-DEMO-002: el DXF de cruce de cada plano y las elevaciones y
    // secciones con el suyo.
    assert.equal(versions.length, 26);
    assert.equal(new Set(versions.map((v) => v.documentId)).size, 25);
  });

  it("la ruta sigue <project>/<document>/<version>_<nombre>", () => {
    for (const v of versions) {
      assert.equal(v.storagePath, `${v.projectId}/${v.documentId}/${v.versionId}_${v.filename}`);
    }
  });

  it("cada archivo existe, es un PDF o un DXF, y su tamaño y sha256 coinciden con la BD", () => {
    for (const v of versions) {
      const path = join(storageDir(), v.storagePath);
      assert.ok(existsSync(path), `falta ${path} (ejecuta npm run db:reset)`);
      const bytes = readFileSync(path);
      if (v.filename.endsWith(".dxf")) {
        assert.ok(bytes.toString("ascii").startsWith("0\nSECTION\n"), v.versionId);
        assert.ok(bytes.toString("ascii").trimEnd().endsWith("EOF"), v.versionId);
      } else {
        assert.equal(bytes.subarray(0, 8).toString("latin1"), "%PDF-1.4");
        assert.ok(bytes.toString("latin1").trimEnd().endsWith("%%EOF"));
      }
      assert.equal(bytes.length, v.fileSize, v.versionId);
      assert.equal(sha256(bytes), v.checksum, v.versionId);
    }
  });

  it("el generador es determinista", () => {
    const [first] = versions;
    assert.equal(sha256(buildPdf(first)), sha256(buildPdf({ ...first })));
  });

  it("la versión vigente de cada documento es su última versión", async () => {
    const stale = await scalar(`
      select count(*)::int from public.documents d
      where d.id::text like 'c0000000-%'
        and d.current_version_id is distinct from (
          select v.id from public.document_versions v where v.document_id = d.id
          order by v.version_number desc limit 1)`);
    assert.equal(stale, 0);
  });
});

describe("cada persona tiene algo que hacer en la demo", () => {
  it("CDE-DEMO-002 está en planos técnicos con el arquitecto activo", async () => {
    const row = (
      await db.query(
        `select project_code, phase, operational_status,
                (select status from public.project_members
                  where project_id = $1 and membership_role = 'arquitecto') as architect
         from public.projects where id = $1`,
        [PROYECTOS.P2],
      )
    ).rows[0];
    assert.deepEqual(row, {
      project_code: "CDE-DEMO-002",
      phase: "planos_tecnicos",
      operational_status: "en_revision",
      architect: "active",
    });
  });

  it("Revisión Técnica, Electricidad, Hidrosanitaria y Paisajismo tienen un plano sometido", async () => {
    for (const key of ["p2Arquitectonico", "p2Electrico", "p2Hidrosanitario", "p2Paisajismo"]) {
      const state = await scalar("select cde_state from public.document_versions where id = $1", [
        VERSIONES[key],
      ]);
      assert.equal(state, "shared", key);
    }
    const reviewers = await scalar(
      `select count(distinct user_id)::int from public.project_members
       where project_id = $1 and status = 'active' and user_id in ($2, $3, $4, $5, $6)`,
      [PROYECTOS.P2, P.revision_tecnica, P.electrica, P.hidrosanitaria, P.paisajismo, P.legal],
    );
    assert.equal(reviewers, 5);
  });

  it("la historia de CDE-DEMO-002 salió de los gates: carta, formulario, anteproyecto v2, estructurales, elevaciones y secciones aprobados, v1 devuelta", async () => {
    const decisions = (
      await db.query(
        `select v.id, r.decision from public.reviews r join public.document_versions v on v.id = r.document_version_id
         where r.project_id = $1 order by r.created_at, v.id`,
        [PROYECTOS.P2],
      )
    ).rows.map((r) => `${r.id.slice(-6)}:${r.decision}`);
    assert.deepEqual(decisions, [
      "020101:aprobado",
      "020201:devuelto",
      "020202:aprobado",
      "020901:aprobado",
      "021101:aprobado",
      // [0087] Elevaciones y secciones del juego ejecutivo, selladas con su DXF de cruce.
      "021701:aprobado",
      "021901:aprobado",
    ]);
    const current = await scalar("select current_version_id from public.documents where id = $1", [
      DOCUMENTOS.p2Anteproyecto,
    ]);
    assert.equal(current, VERSIONES.p2AnteproyectoV2);
  });

  it("Control de Obras tiene una solicitud del contratista por resolver en la obra activa", async () => {
    const pending = await scalar(
      "select count(*)::int from public.contractor_requests where project_id = $1 and status = 'submitted'",
      [PROYECTOS.P1],
    );
    assert.equal(pending, 1);
  });

  it("el propietario conserva un lote vacío para abrir un expediente desde cero", async () => {
    const projects = await scalar(
      `select count(*)::int from public.projects pr join public.properties p on p.id = pr.property_id
       where p.property_code = 'DEMO-LOTE-006'`,
    );
    assert.equal(projects, 0);
  });

  it("Gobernanza tiene un alta pendiente que no aparece en el selector de personas", async () => {
    const row = (
      await db.query("select status, is_demo from public.profiles where id = $1", [PENDIENTE])
    ).rows[0];
    assert.deepEqual(row, { status: "pending", is_demo: false });
  });
});
