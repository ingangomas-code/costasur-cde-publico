import { ROLE_KEYS } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { HttpError, requireUser } from "../lib/request.js";
import {
  assertGovernor,
  decodeCursor,
  idParam,
  item,
  items,
  pageFields,
  paginate,
  run,
} from "./docs-gov-helpers.js";

type Json = Record<string, unknown> & { id: string };

const MEMBERSHIP_ROLES = [
  "propietario",
  "arquitecto",
  "contratista",
  "revisor",
  "control_obras",
  "observador",
] as const;

const usersQuery = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(["pending", "active", "suspended"]).optional(),
  ...pageFields,
});
const statusBody = z.object({ status: z.enum(["pending", "active", "suspended"]) });
const roleBody = z.object({
  roleKey: z.enum(ROLE_KEYS),
  departmentId: z.uuid().nullable().optional(),
});
const roleActiveBody = z.object({ isActive: z.boolean() });
const membershipBody = z.object({
  projectId: z.uuid(),
  userId: z.uuid(),
  membershipRole: z.enum(MEMBERSHIP_ROLES),
  departmentId: z.uuid().nullable().optional(),
  status: z.enum(["pending", "active"]).default("active"),
});
const membershipStatusBody = z.object({ status: z.enum(["pending", "active", "revoked"]) });

// Perfil (sin password_hash) + roles + membresías, en una sola consulta.
const USER_JSON = `
  (to_jsonb(p) - 'password_hash') || jsonb_build_object(
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ur.id, 'role_key', ur.role_key, 'department_id', ur.department_id,
        'department_slug', d.slug, 'is_active', ur.is_active,
        'granted_by', ur.granted_by, 'granted_at', ur.granted_at
      ) order by ur.granted_at, ur.id)
      from public.user_roles ur
      left join public.departments d on d.id = ur.department_id
      where ur.user_id = p.id
    ), '[]'::jsonb),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pm.id, 'project_id', pm.project_id, 'project_code', pr.project_code,
        'membership_role', pm.membership_role, 'department_id', pm.department_id,
        'status', pm.status, 'created_at', pm.created_at
      ) order by pm.created_at, pm.id)
      from public.project_members pm
      left join public.projects pr on pr.id = pm.project_id
      where pm.user_id = p.id
    ), '[]'::jsonb)
  )`;

async function loadUser(db: pg.PoolClient, id: string) {
  return item<Json>(
    db,
    `select ${USER_JSON} as item from public.profiles p where p.id = $1 and not app.hides_owner_data(p.id)`,
    [id],
  );
}

async function assertUserExists(db: pg.PoolClient, id: string) {
  // Las cuentas de propietarios las gestiona Gobernanza, no Administración General (0072).
  const { rowCount } = await db.query(
    "select 1 from public.profiles where id = $1 and not app.hides_owner_data(id)",
    [id],
  );
  if (!rowCount) throw new HttpError(404, "El usuario no existe");
}

export async function governanceRoutes(app: FastifyInstance) {
  app.get("/api/governance/users", async (request) => {
    const userId = requireUser(request);
    const query = usersQuery.parse(request.query);
    const cursor = decodeCursor(query.cursor);
    const rows = await run(userId, async (db) => {
      await assertGovernor(db);
      return items<Json & { sort_key: string }>(
        db,
        `select ${USER_JSON} || jsonb_build_object('sort_key', lower(p.display_name)) as item
         from public.profiles p
         where ($1::text is null or p.status = $1)
           and not app.hides_owner_data(p.id)
           and ($2::text is null or p.display_name ilike '%' || $2 || '%' or p.email ilike '%' || $2 || '%')
           and ($3::text is null or (lower(p.display_name), p.id) > ($3, $4::uuid))
         order by lower(p.display_name), p.id
         limit $5`,
        [
          query.status ?? null,
          query.q?.replace(/[\\%_]/g, (c) => `\\${c}`) || null,
          cursor?.k ?? null,
          cursor?.id ?? null,
          query.limit + 1,
        ],
      );
    });
    const page = paginate(rows, query.limit, (row) => row.sort_key);
    const users = page.items.map(({ sort_key: _sortKey, ...user }) => user);
    return { users, nextCursor: page.nextCursor };
  });

  app.get("/api/governance/users/:id", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    return run(userId, async (db) => {
      await assertGovernor(db);
      const user = await loadUser(db, id);
      if (!user) throw new HttpError(404, "El usuario no existe");
      return { user };
    });
  });

  // Estado del perfil (pending/active/suspended). El trigger audita el cambio.
  app.patch("/api/governance/users/:id", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const { status } = statusBody.parse(request.body);
    return run(userId, async (db) => {
      await assertGovernor(db);
      const { rowCount } = await db.query(
        "update public.profiles set status = $2 where id = $1 and not app.hides_owner_data(id)",
        [id, status],
      );
      if (!rowCount) throw new HttpError(404, "El usuario no existe");
      return { user: await loadUser(db, id) };
    });
  });

  // Asignar un rol (o reactivarlo si existía desactivado). Nunca se borra.
  app.post("/api/governance/users/:id/roles", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const body = roleBody.parse(request.body);
    const role = await run(userId, async (db) => {
      await assertGovernor(db);
      await assertUserExists(db, id);
      const existing = await db.query<{ id: string; is_active: boolean }>(
        `select id, is_active from public.user_roles
         where user_id = $1 and role_key = $2 and department_id is not distinct from $3`,
        [id, body.roleKey, body.departmentId ?? null],
      );
      if (existing.rows[0]?.is_active)
        throw new HttpError(409, "El usuario ya tiene ese rol activo");
      if (existing.rows[0]) {
        return item<Json>(
          db,
          `update public.user_roles set is_active = true, granted_by = $2, granted_at = now()
           where id = $1 returning to_jsonb(user_roles) as item`,
          [existing.rows[0].id, userId],
        );
      }
      return item<Json>(
        db,
        `insert into public.user_roles (user_id, role_key, department_id, granted_by)
         values ($1, $2, $3, $4) returning to_jsonb(user_roles) as item`,
        [id, body.roleKey, body.departmentId ?? null, userId],
      );
    });
    reply.code(201);
    return { role };
  });

  app.patch("/api/governance/roles/:id", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const { isActive } = roleActiveBody.parse(request.body);
    return run(userId, async (db) => {
      await assertGovernor(db);
      const role = await item<Json>(
        db,
        `update public.user_roles set is_active = $2
         where id = $1 and not app.hides_owner_data(user_id)
         returning to_jsonb(user_roles) as item`,
        [id, isActive],
      );
      if (!role) throw new HttpError(404, "El rol no existe");
      return { role };
    });
  });

  // Membresía de proyecto. Nunca se borra: se revoca.
  app.post("/api/governance/memberships", async (request, reply) => {
    const userId = requireUser(request);
    const body = membershipBody.parse(request.body);
    const membership = await run(userId, async (db) => {
      await assertGovernor(db);
      await assertUserExists(db, body.userId);
      const { rowCount } = await db.query("select 1 from public.projects where id = $1", [
        body.projectId,
      ]);
      if (!rowCount) throw new HttpError(404, "El expediente no existe");
      return item<Json>(
        db,
        `insert into public.project_members (
           project_id, user_id, membership_role, department_id, status, invited_by, approved_by
         ) values ($1, $2, $3, $4, $5, $6, case when $5 = 'active' then $6::uuid end)
         returning to_jsonb(project_members) as item`,
        [
          body.projectId,
          body.userId,
          body.membershipRole,
          body.departmentId ?? null,
          body.status,
          userId,
        ],
      );
    });
    reply.code(201);
    return { membership };
  });

  app.patch("/api/governance/memberships/:id", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const { status } = membershipStatusBody.parse(request.body);
    return run(userId, async (db) => {
      await assertGovernor(db);
      const membership = await item<Json>(
        db,
        `update public.project_members
         set status = $2, approved_by = case when $2 = 'active' then $3::uuid else approved_by end
         where id = $1 and not app.hides_owner_data(user_id)
         returning to_jsonb(project_members) as item`,
        [id, status, userId],
      );
      if (!membership) throw new HttpError(404, "La membresía no existe");
      return { membership };
    });
  });
}
