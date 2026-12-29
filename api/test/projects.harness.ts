// Arnes de pruebas API del Agente B: Postgres real, sin mocks, y sin dejar rastro.
//
// Todas las peticiones de un archivo de pruebas se ejecutan dentro de UNA transaccion
// externa que se revierte al final. Cada `withUser` (begin/commit/rollback) se traduce a
// un SAVEPOINT, de modo que la API se comporta igual que en produccion (RLS, triggers,
// funciones app.*) pero la base queda intacta para los demas archivos y agentes.
import { randomUUID } from "node:crypto";
import type { FastifyInstance, InjectOptions } from "fastify";
import type { PoolClient } from "pg";
import { pool } from "../src/db.js";
import { buildServer } from "../src/server.js";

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
} as const;

export const DEMO_PROJECT = "b0000000-0000-4000-8000-000000000001";
export const MISSING = "00000000-0000-4000-8000-0000000000ff";

const SAVEPOINT: Record<string, string> = {
  begin: "savepoint api_request",
  commit: "release savepoint api_request",
  rollback: "rollback to savepoint api_request",
};

export interface Harness {
  app: FastifyInstance;
  /** Conexion de la transaccion externa (para preparar datos con app.* directamente). */
  db: PoolClient;
  /** Peticion como persona (cabecera x-cde-user); `null` = sin sesion. */
  call(
    user: string | null,
    method: InjectOptions["method"],
    url: string,
    payload?: unknown,
  ): Promise<{ statusCode: number; body: Record<string, unknown> & { error?: string } }>;
  close(): Promise<void>;
}

export async function openHarness(): Promise<Harness> {
  process.env.LOG_LEVEL = "silent";
  const db = await pool.connect();
  await db.query("begin");

  const shared = new Proxy(db, {
    get(target, prop, receiver) {
      if (prop === "release") return () => undefined;
      if (prop === "query") {
        return (text: unknown, ...rest: unknown[]) => {
          const mapped =
            typeof text === "string" ? SAVEPOINT[text.trim().toLowerCase()] : undefined;
          return (target.query as (...args: unknown[]) => unknown)(mapped ?? text, ...rest);
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });

  const originalConnect = pool.connect;
  pool.connect = (async () => shared) as unknown as typeof pool.connect;

  const app = await buildServer();

  return {
    app,
    db,
    async call(user, method, url, payload) {
      const res = await app.inject({
        method,
        url,
        headers: user ? { "x-cde-user": user } : {},
        ...(payload === undefined ? {} : { payload: payload as InjectOptions["payload"] }),
      });
      const body = res.body ? (res.json() as Record<string, unknown>) : {};
      return { statusCode: res.statusCode, body };
    },
    async close() {
      await app.close();
      pool.connect = originalConnect;
      await db.query("rollback");
      db.release();
      await pool.end();
    },
  };
}

/** Registra un documento (v1 sometida) llamando directamente a app.register_document. */
export async function registerDoc(
  h: Harness,
  userId: string,
  projectId: string,
  category: string,
  title = "Documento de prueba",
): Promise<{ documentId: string; versionId: string }> {
  const documentId = randomUUID();
  const versionId = randomUUID();
  await h.db.query("select set_config('app.user_id', $1, true)", [userId]);
  await h.db.query(
    "select app.register_document($1,$2,$3,$4,$5,null,false,'plano.pdf','application/pdf',2048,$6,$7)",
    [
      documentId,
      versionId,
      projectId,
      category,
      title,
      "b".repeat(64),
      `${projectId}/${documentId}/${versionId}_plano.pdf`,
    ],
  );
  return { documentId, versionId };
}

/**
 * Desiste de las obras nuevas abiertas en ESTA transacción de prueba (created_at = now()): el CDE
 * admite una sola obra nueva abierta por solar (0078) y varias pruebas abren otra en el lote 6.
 */
export async function releaseTestProjects(h: Harness): Promise<void> {
  await h.db.query("select set_config('app.user_id', $1, true)", [P.admin]);
  const { rows } = await h.db.query<{ id: string }>(
    "select id from public.projects where created_at = now() and project_type = 'obra_nueva' and phase <> 'archivo'",
  );
  for (const row of rows) {
    await h.db.query("select app.withdraw_project($1, 'Prueba: libera el solar')", [row.id]);
  }
}

/** Lectura auxiliar como administrador (RLS completo) para verificar estado en la BD. */
export async function adminQuery<T>(h: Harness, sql: string, params: unknown[] = []): Promise<T[]> {
  await h.db.query("select set_config('app.user_id', $1, true)", [P.admin]);
  const result = await h.db.query(sql, params);
  return result.rows as T[];
}

/**
 * Recorre un listado paginado completo (limit=100). Con el inventario poblado (seed 03, ~765
 * activos) los activos demo ya no caben en la primera página.
 */
export async function listAll<T>(
  h: Harness,
  user: string,
  path: string,
  key: string,
): Promise<T[]> {
  const rows: T[] = [];
  let cursor: string | null = null;
  do {
    const sep = path.includes("?") ? "&" : "?";
    const res = await h.call(
      user,
      "GET",
      `${path}${sep}limit=100${cursor ? `&cursor=${cursor}` : ""}`,
    );
    if (res.statusCode !== 200) throw new Error(`${path}: ${res.statusCode}`);
    rows.push(...(res.body[key] as T[]));
    cursor = res.body.nextCursor as string | null;
  } while (cursor);
  return rows;
}

/** Id de un activo por su código (lectura como administrador). */
export async function propertyIdOf(h: Harness, code: string): Promise<string> {
  const rows = await adminQuery<{ id: string }>(
    h,
    "select id from public.properties where property_code = $1",
    [code],
  );
  if (!rows[0]) throw new Error(`no existe el activo ${code}`);
  return rows[0].id;
}

/** Un supervisor de Control de Obras que no es el jefe del departamento. */
export async function otherSupervisorOf(h: Harness): Promise<string> {
  const rows = await adminQuery<{ id: string }>(
    h,
    `select ur.user_id as id from public.user_roles ur
      where ur.role_key = 'control_obras' and ur.is_active
        and ur.user_id <> (select head_id from public.departments where slug = 'control_obras')
      order by ur.user_id limit 1`,
    [],
  );
  if (!rows[0]) throw new Error("no hay otro supervisor de Control de Obras");
  return rows[0].id;
}

interface SlotRow {
  key: string;
  stage: string;
  sheet_key: string;
  format: string;
  rule: string;
  status: string;
  multiple: boolean;
  instance_id: string | null;
  waiver: unknown;
  documents: unknown[];
}

const as = (h: Harness, userId: string) =>
  h.db.query("select set_config('app.user_id', $1, true)", [userId]);

/**
 * [0087] Completa los espacios de la etapa en curso como lo harían quien tramita y los
 * revisores: marca «no aplica» los «si aplica» vacíos, carga PDF y DWG en los obligatorios que
 * falten (solo en la base) y aprueba lo que quede en revisión de la etapa, como Administración
 * (en un plano de disciplina, primero el dictamen y luego el sello).
 */
export async function completeStageSlots(
  h: Harness,
  projectId: string,
  { uploader = P.architect, approver = P.admin }: { uploader?: string; approver?: string } = {},
): Promise<void> {
  await as(h, P.admin);
  const state = (
    await h.db.query<{ s: { stages: { stage: string; state: string }[]; slots: SlotRow[] } }>(
      "select app.project_slots($1) as s",
      [projectId],
    )
  ).rows[0]!.s;
  const stage = state.stages.find((s) => s.state === "actual")?.stage;
  if (!stage) return;
  const inStage = state.slots.filter((s) => s.stage === stage && !s.multiple);
  const waived = new Set<string>();
  for (const slot of inStage) {
    const empty = inStage
      .filter((s) => s.sheet_key === slot.sheet_key && s.instance_id === slot.instance_id)
      .every((s) => s.documents.length === 0);
    if (slot.rule === "condicional" && !slot.waiver && empty && !waived.has(slot.sheet_key)) {
      waived.add(slot.sheet_key);
      await as(h, P.admin);
      await h.db.query("select app.waive_slot($1, $2, $3, 'Prueba: no aplica')", [
        projectId,
        stage,
        slot.sheet_key,
      ]);
    }
  }
  for (const slot of inStage) {
    if (slot.rule !== "obligatorio" || slot.status !== "falta") continue;
    await as(h, P.admin);
    const target = (
      await h.db.query<{ t: { category: string; title: string } }>(
        "select app.slot_target($1, $2, $3) as t",
        [projectId, slot.key, slot.instance_id],
      )
    ).rows[0]!.t;
    const documentId = randomUUID();
    const versionId = randomUUID();
    const file = slot.format === "dwg" ? "plano.dwg" : "plano.pdf";
    await as(h, uploader);
    await h.db.query(
      "select set_config('app.slot_key', $1, true), set_config('app.slot_instance_id', $2, true)",
      [slot.key, slot.instance_id ?? ""],
    );
    await h.db.query("select app.register_document($1,$2,$3,$4,$5,null,false,$6,$7,2048,$8,$9)", [
      documentId,
      versionId,
      projectId,
      target.category,
      target.title,
      file,
      slot.format === "dwg" ? "image/vnd.dwg" : "application/pdf",
      randomUUID().replaceAll("-", "").padEnd(64, "0"),
      `${projectId}/${documentId}/${versionId}_${file}`,
    ]);
  }
  await as(h, P.admin);
  const pending = await h.db.query<{ version_id: string }>(
    `select d.current_version_id as version_id
       from public.documents d
       join public.document_slots s on s.key = d.slot_key
      where d.project_id = $1 and d.cde_state = 'shared' and s.stage = $2
        and not (s.format = 'dwg' and not s.multiple)`,
    [projectId, stage],
  );
  const REVIEW = "select app.submit_workflow_review($1, $2, $3, 'aprobado', 'ok')";
  for (const row of pending.rows) {
    await as(h, approver);
    await h.db.query(REVIEW, [projectId, row.version_id, stage]);
    const state = await h.db.query<{ cde_state: string }>(
      "select cde_state from public.document_versions where id = $1",
      [row.version_id],
    );
    if (state.rows[0]?.cde_state === "shared") {
      await as(h, approver);
      await h.db.query(REVIEW, [projectId, row.version_id, stage]);
    }
  }
}

/**
 * [0087] Se sella el PDF con el DWG de su hoja al día: carga ese DWG (solo en la base y con
 * tantas versiones como el PDF), como haría quien tramita. No hace nada si el PDF no ocupa el
 * espacio de un plano.
 */
export async function uploadCompanionDwg(
  h: Harness,
  userId: string,
  projectId: string,
  pdfDocumentId: string,
): Promise<void> {
  await as(h, P.admin);
  const pair = (
    await h.db.query<{
      key: string;
      category: string;
      title: string;
      instance: string | null;
      pdf_version: number;
    }>(
      `select s2.key, d.category, d.title, d.slot_instance_id as instance,
              (select v.version_number from public.document_versions v
                where v.id = d.current_version_id) as pdf_version
         from public.documents d
         join public.document_slots s on s.key = d.slot_key and s.format = 'pdf' and not s.multiple
         join public.document_slots s2 on s2.stage = s.stage and s2.sheet_key = s.sheet_key
                                      and s2.format = 'dwg' and not s2.multiple
        where d.id = $1`,
      [pdfDocumentId],
    )
  ).rows[0];
  if (!pair) return;
  const documentId = randomUUID();
  const versionId = randomUUID();
  await as(h, userId);
  await h.db.query(
    "select set_config('app.slot_key', $1, true), set_config('app.slot_instance_id', $2, true)",
    [pair.key, pair.instance ?? ""],
  );
  await h.db.query(
    "select app.register_document($1,$2,$3,$4,$5,null,false,'plano.dwg','image/vnd.dwg',2048,$6,$7)",
    [
      documentId,
      versionId,
      projectId,
      pair.category,
      `${pair.title} · DWG`,
      randomUUID().replaceAll("-", "").padEnd(64, "0"),
      `${projectId}/${documentId}/${versionId}_plano.dwg`,
    ],
  );
  // Al día con el PDF: tantas versiones como él.
  for (let n = 1; n < pair.pdf_version; n += 1) {
    const next = randomUUID();
    await h.db.query(
      "select app.add_document_version($1,$2,'plano.dwg','image/vnd.dwg',2048,$3,$4)",
      [
        documentId,
        next,
        randomUUID().replaceAll("-", "").padEnd(64, "0"),
        `${projectId}/${documentId}/${next}_plano.dwg`,
      ],
    );
  }
}
