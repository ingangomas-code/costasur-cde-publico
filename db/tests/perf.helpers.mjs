// Volumen sintético y consultas de los listados principales para medir planes con EXPLAIN.
// Lo usan db/tests/perf.indexes.test.mjs y db/scripts/perf-report.mjs. Todo se carga dentro
// de la transacción del llamador (como propietario de la base) y se revierte al terminar.
import { readFileSync } from "node:fs";

export const PERSONA = {
  admin: "a0000000-0000-4000-8000-000000000001",
  arquitecto: "a0000000-0000-4000-8000-000000000004",
  control: "a0000000-0000-4000-8000-000000000007",
};

/** Volumen del informe: «escala real» de Costasur con margen (miles de expedientes). */
export const VOLUME = {
  users: 400,
  properties: 2000,
  projects: 6000,
  documentsPerProject: 8,
  requests: 20000,
  notificationsPerPersona: 30000,
  notifications: 60000,
  activities: 30000,
};

/** Volumen de las pruebas: basta para que el planificador prefiera los índices. */
export const TEST_VOLUME = {
  users: 100,
  properties: 500,
  projects: 2000,
  documentsPerProject: 4,
  requests: 6000,
  notificationsPerPersona: 6000,
  notifications: 6000,
  activities: 9000,
};

/**
 * Carga el volumen sin disparar triggers (session_replication_role = replica): los datos son
 * coherentes por construcción y así la carga tarda segundos. Solo vive en esta transacción.
 */
export async function loadVolume(db, volume = VOLUME) {
  await db.query("set local session_replication_role = replica");
  const v = volume;
  await db.query(
    `insert into public.profiles (id, email, display_name, status)
     select ('f0000000-0000-4000-8000-' || lpad(to_hex(g), 12, '0'))::uuid,
            'perf' || g || '@perf.test', 'Perf ' || g, 'active'
     from generate_series(1, $1) g`,
    [v.users],
  );
  await db.query(
    `insert into public.properties (property_code, property_type, name, owner_user_id)
     select 'PERF-P-' || g, 'solar', 'Activo ' || g,
            ('f0000000-0000-4000-8000-' || lpad(to_hex(1 + g % $2), 12, '0'))::uuid
     from generate_series(1, $1) g`,
    [v.properties, v.users],
  );
  await db.query(
    `insert into public.projects (property_id, project_code, title, project_type, phase,
                                  operational_status, created_by, created_at)
     select p.id, 'PERF-X-' || g, 'Expediente ' || g, 'obra_nueva',
            (array['anteproyecto','planos_tecnicos','obra_activa','cierre'])[1 + g % 4],
            'en_revision', $3::uuid,
            timestamptz '2028-01-01' + make_interval(mins => g * 251)
     from generate_series(1, $1) g
     join lateral (select id from public.properties
                   where property_code = 'PERF-P-' || (1 + g % $2)) p on true`,
    [v.projects, v.properties, PERSONA.admin],
  );
  // Miembros: propietario sintético en todos, el arquitecto demo en 1 de cada 100 y Control
  // en 1 de cada 3 (así RLS tiene que filtrar de verdad).
  await db.query(
    `insert into public.project_members (project_id, user_id, membership_role, status)
     select pr.id, pp.owner_user_id, 'propietario', 'active'
     from public.projects pr join public.properties pp on pp.id = pr.property_id
     where pr.project_code like 'PERF-X-%'
     union all
     select pr.id, $1::uuid, 'arquitecto', 'active'
     from public.projects pr
     where pr.project_code like 'PERF-X-%' and substr(pr.project_code, 8)::int % 100 = 0
     union all
     select pr.id, $2::uuid, 'control_obras', 'active'
     from public.projects pr
     where pr.project_code like 'PERF-X-%' and substr(pr.project_code, 8)::int % 3 = 0`,
    [PERSONA.arquitecto, PERSONA.control],
  );
  await db.query(
    `insert into public.documents (project_id, category, title, cde_state, created_by, created_at)
     select pr.id, (array['anteproyecto','arquitectonico','estructural','licencia'])[1 + d % 4],
            'Documento ' || d, 'shared', $2::uuid, pr.created_at + make_interval(hours => d)
     from public.projects pr cross join generate_series(1, $1) d
     where pr.project_code like 'PERF-X-%'`,
    [v.documentsPerProject, PERSONA.admin],
  );
  await db.query(
    `insert into public.document_versions (id, document_id, version_number, original_filename,
                                           storage_path, mime_type, file_size_bytes,
                                           checksum_sha256, cde_state, uploaded_by)
     select x.version_id, x.document_id, 1, 'plano.pdf',
            x.project_id || '/' || x.document_id || '/' || x.version_id || '_plano.pdf',
            'application/pdf', 1000, repeat('0', 64), 'shared', x.created_by
     from (
       select gen_random_uuid() as version_id, d.id as document_id, d.project_id, d.created_by
       from public.documents d join public.projects pr on pr.id = d.project_id
       where pr.project_code like 'PERF-X-%'
     ) x`,
  );
  await db.query(
    `update public.documents d set current_version_id = v.id
     from public.document_versions v
     where v.document_id = d.id and d.current_version_id is null`,
  );
  await db.query(
    `insert into public.contractor_requests (project_id, requested_by, request_type, status,
                                             created_at)
     select pr.id, $3::uuid, 'inspeccion_tecnica',
            (array['submitted','in_review','approved','completed'])[1 + g % 4],
            pr.created_at + make_interval(days => g % 30)
     from generate_series(1, $1) g
     join public.projects pr on pr.project_code = 'PERF-X-' || (1 + g % $2)`,
    [v.requests, v.projects, PERSONA.admin],
  );
  await db.query(
    `insert into public.notifications (user_id, notification_type, title, body, read_at,
                                       created_at)
     select case when g <= $1::int then $3::uuid
                 else ('f0000000-0000-4000-8000-' || lpad(to_hex(1 + g % $4::int), 12, '0'))::uuid end,
            'perf', 'Aviso ' || g, 'Cuerpo',
            case when g % 10 = 0 then null else timestamptz '2030-01-01' end,
            timestamptz '2028-01-01' + make_interval(mins => g * 17)
     from generate_series(1, $1::int + $2::int) g`,
    [v.notificationsPerPersona, v.notifications, PERSONA.control, v.users],
  );
  await db.query(
    `insert into public.calendar_activities (project_id, organizer_id, activity_type, title,
                                             starts_at, ends_at, visibility)
     select pr.id, $3::uuid, 'visita', 'Visita ' || g,
            timestamptz '2028-01-01' + make_interval(hours => g),
            timestamptz '2028-01-01' + make_interval(hours => g, mins => 90),
            'project_members'
     from generate_series(1, $1) g
     join public.projects pr on pr.project_code = 'PERF-X-' || (1 + g % $2)`,
    [v.activities, v.projects, PERSONA.admin],
  );
  await db.query("set local session_replication_role = origin");
  for (const table of [
    "profiles",
    "properties",
    "projects",
    "project_members",
    "documents",
    "document_versions",
    "contractor_requests",
    "notifications",
    "calendar_activities",
  ]) {
    await db.query(`analyze public.${table}`);
  }
}

/** Expediente PERF-X-300: tiene documentos y en él son miembros el arquitecto y Control. */
export async function sampleProject(db) {
  const { rows } = await db.query(
    "select id from public.projects where project_code = 'PERF-X-300'",
  );
  return rows[0].id;
}

/**
 * Consultas de los listados principales, tal como las lanza la API (api/src/routes/*):
 * mismas tablas, filtros, orden y límite. `params(ctx)` construye sus parámetros.
 */
export const LISTINGS = [
  {
    key: "expedientes",
    label: "GET /api/projects",
    sql: `select pr.*, case when p.id is null then null else jsonb_build_object(
                   'id', p.id, 'property_code', p.property_code, 'name', p.name) end as property
          from public.projects pr
          left join public.properties p on p.id = pr.property_id
          where ($1::text is null or pr.phase = $1)
            and ($2::text is null or pr.operational_status = $2)
            and ($3::uuid is null or pr.property_id = $3)
            and ($4::text is null or (pr.created_at, pr.id) < ($4::text::timestamptz, $5::uuid))
          order by pr.created_at desc, pr.id desc
          limit 51`,
    params: () => [null, null, null, null, null],
  },
  {
    key: "documentos",
    label: "GET /api/projects/:id/documents",
    sql: `select to_jsonb(d) || jsonb_build_object(
                   'current_version', case when v.id is null then null
                                           else to_jsonb(v) - 'storage_path' end) as item
          from public.documents d
          left join public.document_versions v on v.id = d.current_version_id
          where d.project_id = $1
            and ($2::text is null or d.category = $2)
            and ($3::timestamptz is null or (d.created_at, d.id) < ($3::timestamptz, $4::uuid))
          order by d.created_at desc, d.id desc
          limit 51`,
    params: (ctx) => [ctx.projectId, null, null, null],
  },
  {
    key: "bandeja",
    label: "GET /api/requests (bandeja de Control)",
    sql: `select r.*, pf.display_name as requested_by_name, pr.project_code
          from public.contractor_requests r
          join public.projects pr on pr.id = r.project_id
          left join public.profiles pf on pf.id = r.requested_by
          where ($1::text is null or r.status = $1)
            and ($2::uuid is null or r.project_id = $2)
            and ($3::text is null or (r.created_at, r.id) < ($3::text::timestamptz, $4::uuid))
          order by r.created_at desc, r.id desc
          limit 51`,
    params: () => ["submitted", null, null, null],
  },
  {
    key: "notificaciones",
    label: "GET /api/notifications",
    sql: `select to_jsonb(n) as item
          from public.notifications n
          where n.user_id = app.current_user_id()
            and (not $1::boolean or n.read_at is null)
            and ($2::timestamptz is null or (n.created_at, n.id) < ($2::timestamptz, $3::uuid))
          order by n.created_at desc, n.id desc
          limit 51`,
    params: () => [false, null, null],
  },
  {
    key: "calendario",
    label: "GET /api/calendar/activities (un mes)",
    sql: `select to_jsonb(ca) || jsonb_build_object('project_code', pr.project_code) as item
          from public.calendar_activities ca
          left join public.projects pr on pr.id = ca.project_id
          where ca.starts_at < $2 and ca.ends_at > $1
            and ($3::uuid is null or ca.project_id = $3)
            and ($4::uuid is null or ca.department_id = $4)
            and ($5::uuid is null or ca.supervisor_id = $5)
          order by ca.starts_at, ca.id
          limit 500`,
    params: () => ["2030-06-01T00:00:00-04:00", "2030-07-01T00:00:00-04:00", null, null, null],
  },
];

/** Recorre el plan JSON y devuelve los índices usados. */
export function indexesInPlan(plan) {
  const found = new Set();
  const walk = (node) => {
    if (node["Index Name"]) found.add(node["Index Name"]);
    for (const child of node.Plans ?? []) walk(child);
  };
  walk(plan.Plan);
  return [...found];
}

/**
 * EXPLAIN de una consulta como `userId` con RLS (rol cde_app). Con `analyze: false` solo
 * planifica (rápido; lo usan las pruebas); por defecto la ejecuta y mide.
 */
export async function explainAs(db, userId, listing, ctx, { analyze = true } = {}) {
  await db.query("savepoint explain_as");
  try {
    await db.query("set local role cde_app");
    await db.query("select set_config('app.user_id', $1, true)", [userId]);
    const { rows } = await db.query(
      `explain (${analyze ? "analyze, buffers, " : ""}format json) ${listing.sql}`,
      listing.params(ctx),
    );
    const plan = rows[0]["QUERY PLAN"][0];
    return { ms: plan["Execution Time"], indexes: indexesInPlan(plan) };
  } finally {
    await db.query("rollback to savepoint explain_as");
    await db.query("release savepoint explain_as");
  }
}

/** Nombres de los índices que crean las migraciones 004x (las de rendimiento). */
export function perfMigrationIndexes(migrationsDir) {
  const names = [];
  for (const file of ["0040_indices_rendimiento.sql"]) {
    const sql = readFileSync(new URL(file, migrationsDir), "utf8");
    for (const match of sql.matchAll(/create index (?:if not exists )?(\w+)/gi)) {
      names.push(match[1]);
    }
  }
  return names;
}
