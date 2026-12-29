// Utilidades compartidas por las pruebas de BD del Agente B (works*.test.mjs).
// Cada archivo abre una transaccion como cde_app (RLS activo) y la revierte al final.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import dotenv from "dotenv";
import pg from "pg";
import { completeRegistrationSql } from "./lib/registration.mjs";

dotenv.config({ path: new URL("../../.env", import.meta.url), quiet: true });

const URL_APP =
  process.env.DATABASE_URL_APP ?? "postgres://cde_app:cde_app_local@localhost:55432/costasur_cde";

export const P = {
  admin: "a0000000-0000-4000-8000-000000000001",
  gobernanza: "a0000000-0000-4000-8000-000000000002",
  owner: "a0000000-0000-4000-8000-000000000003",
  architect: "a0000000-0000-4000-8000-000000000004",
  contractor: "a0000000-0000-4000-8000-000000000005",
  review: "a0000000-0000-4000-8000-000000000006",
  control: "a0000000-0000-4000-8000-000000000007",
  legal: "a0000000-0000-4000-8000-000000000008",
  electrica: "a0000000-0000-4000-8000-000000000009",
};

export const DEMO_PROJECT = "b0000000-0000-4000-8000-000000000001";
export const MISSING = "00000000-0000-4000-8000-0000000000ff";

/** Abre una transaccion de prueba y devuelve los ayudantes ligados a ella. */
export async function openTx() {
  const db = new pg.Client({ connectionString: URL_APP });
  await db.connect();
  await db.query("begin");

  async function as(userId, sql, params = []) {
    await db.query("select set_config('app.user_id', $1, true)", [userId ?? ""]);
    return db.query(sql, params);
  }

  async function one(userId, sql, params = []) {
    const { rows } = await as(userId, sql, params);
    return rows[0];
  }

  async function expectError(userId, sql, params, sqlstate) {
    await db.query("savepoint attempt");
    try {
      await as(userId, sql, params);
      assert.fail(`se esperaba el error ${sqlstate}`);
    } catch (error) {
      if (error.name === "AssertionError") throw error;
      assert.equal(error.code, sqlstate, error.message);
    } finally {
      await db.query("rollback to savepoint attempt");
    }
  }

  async function close() {
    await db.query("rollback");
    await db.end();
  }

  return { db, as, one, expectError, close };
}

/**
 * Desiste de los trámites que abrió ESTA transacción de prueba (created_at = now()) y que aún se
 * pueden desistir: una propiedad admite un solo expediente abierto (0078, 0084) y varias pruebas
 * abren otro sobre el mismo lote.
 */
export async function releaseTestProjects(tx) {
  const { rows } = await tx.as(
    P.admin,
    `select id from public.projects
      where created_at = now()
        and phase in ('autorizacion_inicial', 'anteproyecto', 'revision_tecnica', 'directorio', 'planos_tecnicos')`,
  );
  for (const row of rows) {
    await tx.as(P.admin, "select app.withdraw_project($1, 'Prueba: libera la propiedad')", [
      row.id,
    ]);
  }
}

/** Propiedades del propietario demo libres para abrir trámites, en orden de preferencia. */
const OWNER_FREE = ["DEMO-LOTE-006", "DEMO-LOTE-008", "DEMO-VILLA-005"];
/** Un solar sin construir solo admite obra nueva o limpieza (0085); lo demás va a la villa. */
const SOLAR_TYPES = ["obra_nueva", "mantenimiento"];

/**
 * Una propiedad del propietario demo sin expediente abierto para el tipo de trámite: el lote
 * vacío DEMO-LOTE-006 si está libre; si una prueba anterior dejó ahí una obra ya iniciada (no se
 * desiste), el siguiente. Remodelación, anexo, paneles y demás van a su villa libre.
 */
export async function freeOwnerLot(tx, type = "obra_nueva") {
  await releaseTestProjects(tx);
  const candidates = SOLAR_TYPES.includes(type) ? OWNER_FREE : ["DEMO-VILLA-005"];
  const { rows } = await tx.as(
    P.admin,
    `select p.property_code, p.id from public.properties p
      where p.property_code = any ($1)
        and not exists (select 1 from public.projects pr where pr.property_id = p.id and pr.phase <> 'archivo')`,
    [candidates],
  );
  const free = candidates.map((code) => rows.find((r) => r.property_code === code)).find(Boolean);
  if (!free) throw new Error("No queda una propiedad libre del propietario demo para la prueba");
  return free.id;
}

/** Abre un expediente nuevo del propietario demo sobre su lote vacio (fase autorizacion_inicial). */
export async function newOwnerProject(tx, title = "Expediente de prueba") {
  const lot = await freeOwnerLot(tx);
  return tx.one(
    P.owner,
    "select * from app.create_project($1, null, $2, 'obra_nueva', 'architect.demo@costasur.com')",
    [lot, title],
  );
}

export async function registerDoc(tx, userId, projectId, category, title = "Documento") {
  const documentId = randomUUID();
  const versionId = randomUUID();
  await tx.as(
    userId,
    "select app.register_document($1,$2,$3,$4,$5,null,false,'doc.pdf','application/pdf',1024,$6,$7)",
    [
      documentId,
      versionId,
      projectId,
      category,
      title,
      "a".repeat(64),
      `${projectId}/${documentId}/${versionId}_doc.pdf`,
    ],
  );
  await companionDwg(tx, userId, projectId, documentId);
  return { documentId, versionId };
}

const sha = () => randomUUID().replaceAll("-", "").padEnd(64, "0");

/**
 * [0087] Un plano se sella solo con el DWG de su hoja cargado y al día. Si el PDF cayó en el
 * espacio de un plano, el ayudante le carga su DWG sintético (como haría quien tramita); con
 * `bump`, sube el DWG a la misma versión que el PDF.
 */
export async function companionDwg(tx, userId, projectId, pdfDocumentId, { bump = false } = {}) {
  const { rows } = await tx.as(
    P.admin,
    `select s2.key, d.category, d.title, d.slot_instance_id, v.version_number as pdf_version,
            (select x.id from public.documents x
              where x.project_id = d.project_id and x.slot_key = s2.key
                and x.slot_instance_id is not distinct from d.slot_instance_id
                and x.cde_state <> 'archive' limit 1) as dwg_id,
            (select xv.version_number from public.documents x
               join public.document_versions xv on xv.id = x.current_version_id
              where x.project_id = d.project_id and x.slot_key = s2.key
                and x.slot_instance_id is not distinct from d.slot_instance_id
                and x.cde_state <> 'archive' limit 1) as dwg_version
       from public.documents d
       join public.document_versions v on v.id = d.current_version_id
       join public.document_slots s on s.key = d.slot_key and s.format = 'pdf' and not s.multiple
       join public.document_slots s2 on s2.stage = s.stage and s2.sheet_key = s.sheet_key
                                    and s2.format = 'dwg' and not s2.multiple
      where d.id = $1`,
    [pdfDocumentId],
  );
  const pair = rows[0];
  if (!pair) return null;
  let dwgId = pair.dwg_id;
  let dwgVersion = pair.dwg_version;
  if (!dwgId) {
    const documentId = randomUUID();
    const versionId = randomUUID();
    await tx.as(
      userId,
      "select set_config('app.slot_key', $1, true), set_config('app.slot_instance_id', $2, true)",
      [pair.key, pair.slot_instance_id ?? ""],
    );
    await tx.as(
      userId,
      "select app.register_document($1,$2,$3,$4,$5,null,false,'plano.dwg','image/vnd.dwg',1024,$6,$7)",
      [
        documentId,
        versionId,
        projectId,
        pair.category,
        `${pair.title} · DWG`,
        sha(),
        `${projectId}/${documentId}/${versionId}_plano.dwg`,
      ],
    );
    dwgId = documentId;
    dwgVersion = 1;
  }
  if (bump) {
    for (let n = dwgVersion; n < pair.pdf_version; n += 1) {
      const versionId = randomUUID();
      await tx.as(
        userId,
        "select app.add_document_version($1,$2,'plano.dwg','image/vnd.dwg',1024,$3,$4)",
        [dwgId, versionId, sha(), `${projectId}/${dwgId}/${versionId}_plano.dwg`],
      );
    }
  }
  return dwgId;
}

/**
 * [0087] Completa los espacios de la etapa en curso como lo haría quien tramita: marca «no
 * aplica» los «si aplica» vacíos y carga PDF y DWG en los obligatorios que falten. Devuelve
 * los PDF cargados ({ documentId, versionId }) para que la prueba los apruebe.
 */
export async function fillStageSlots(tx, projectId, userId = P.admin) {
  const slots = (await tx.one(P.admin, "select app.project_slots($1) as s", [projectId])).s;
  const stage = slots.stages.find((s) => s.state === "actual")?.stage;
  if (!stage) return [];
  const inStage = slots.slots.filter((s) => s.stage === stage && !s.multiple);
  const waived = new Set();
  for (const slot of inStage) {
    const sheetEmpty = inStage
      .filter((s) => s.sheet_key === slot.sheet_key && s.instance_id === slot.instance_id)
      .every((s) => s.documents.length === 0);
    if (slot.rule === "condicional" && !slot.waiver && sheetEmpty && !waived.has(slot.sheet_key)) {
      waived.add(slot.sheet_key);
      await tx.as(P.admin, "select app.waive_slot($1, $2, $3, 'Prueba: no aplica')", [
        projectId,
        stage,
        slot.sheet_key,
      ]);
    }
  }
  const pdfs = [];
  for (const slot of inStage) {
    if (slot.rule !== "obligatorio" || slot.status !== "falta") continue;
    const target = (
      await tx.one(P.admin, "select app.slot_target($1, $2, $3) as t", [
        projectId,
        slot.key,
        slot.instance_id,
      ])
    ).t;
    const documentId = randomUUID();
    const versionId = randomUUID();
    const file = slot.format === "dwg" ? "plano.dwg" : "plano.pdf";
    await tx.as(
      userId,
      "select set_config('app.slot_key', $1, true), set_config('app.slot_instance_id', $2, true)",
      [slot.key, slot.instance_id ?? ""],
    );
    await tx.as(
      userId,
      "select app.register_document($1,$2,$3,$4,$5,null,false,$6,$7,1024,$8,$9)",
      [
        documentId,
        versionId,
        projectId,
        target.category,
        target.title,
        file,
        slot.format === "dwg" ? "image/vnd.dwg" : "application/pdf",
        sha(),
        `${projectId}/${documentId}/${versionId}_${file}`,
      ],
    );
    if (slot.format === "pdf") pdfs.push({ documentId, versionId, category: target.category });
  }
  return pdfs;
}

/**
 * [0087] Aprueba (sella) lo que quedó en revisión de la etapa, como Administración: en un plano
 * de disciplina, primero por el departamento (dictamen) y luego por Arquitectura (sello).
 */
export async function approveStage(tx, projectId, stage) {
  const { rows } = await tx.as(
    P.admin,
    `select d.current_version_id as version_id, d.category
       from public.documents d
       join public.document_slots s on s.key = d.slot_key
      where d.project_id = $1 and d.cde_state = 'shared' and s.stage = $2
        and not (s.format = 'dwg' and not s.multiple)`,
    [projectId, stage],
  );
  const REVIEW = "select app.submit_workflow_review($1, $2, $3, 'aprobado', 'ok')";
  for (const row of rows) {
    await tx.as(P.admin, REVIEW, [projectId, row.version_id, stage]);
    const state = await tx.one(
      P.admin,
      "select cde_state from public.document_versions where id = $1",
      [row.version_id],
    );
    if (state.cde_state === "shared")
      await tx.as(P.admin, REVIEW, [projectId, row.version_id, stage]);
  }
}

/**
 * Completa el Registro de Obra 01.05 (R3.1, migración 0064) de un expediente en inicio de obra
 * con contratista autorizado. Después, Control de Obras puede emitir la licencia.
 */
export function completeRegistration(tx, projectId) {
  return completeRegistrationSql(tx.as, P, projectId);
}
