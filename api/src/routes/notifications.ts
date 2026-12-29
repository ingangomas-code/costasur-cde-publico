import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { HttpError, requireUser } from "../lib/request.js";
import {
  decodeCursor,
  formBoolean,
  idParam,
  item,
  items,
  pageFields,
  paginate,
  run,
} from "./docs-gov-helpers.js";

const listQuery = z.object({ unread: formBoolean.optional(), ...pageFields });

// Notificaciones del usuario actual (las generan triggers y funciones SQL; RLS: solo las propias).
export async function notificationRoutes(app: FastifyInstance) {
  app.get("/api/notifications", async (request) => {
    const userId = requireUser(request);
    const query = listQuery.parse(request.query);
    const cursor = decodeCursor(query.cursor);
    const { rows, unreadCount } = await run(userId, async (db) => {
      const list = await items<{ id: string; created_at: string }>(
        db,
        `select to_jsonb(n) as item
         from public.notifications n
         where n.user_id = app.current_user_id()
           and (not $1::boolean or n.read_at is null)
           and ($2::timestamptz is null or (n.created_at, n.id) < ($2::timestamptz, $3::uuid))
         order by n.created_at desc, n.id desc
         limit $4`,
        [query.unread ?? false, cursor?.k ?? null, cursor?.id ?? null, query.limit + 1],
      );
      const count = await db.query<{ n: number }>(
        `select count(*)::int as n from public.notifications
         where user_id = app.current_user_id() and read_at is null`,
      );
      return { rows: list, unreadCount: count.rows[0]?.n ?? 0 };
    });
    const page = paginate(rows, query.limit, (row) => row.created_at);
    return { notifications: page.items, unreadCount, nextCursor: page.nextCursor };
  });

  app.post("/api/notifications/read-all", async (request) => {
    const userId = requireUser(request);
    const updated = await run(userId, async (db) => {
      const { rowCount } = await db.query(
        `update public.notifications set read_at = now()
         where user_id = app.current_user_id() and read_at is null`,
      );
      return rowCount ?? 0;
    });
    return { updated };
  });

  app.post("/api/notifications/:id/read", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    return run(userId, async (db) => {
      // Idempotente: conserva la primera fecha de lectura.
      const notification = await item<Record<string, unknown>>(
        db,
        `update public.notifications set read_at = coalesce(read_at, now())
         where id = $1 returning to_jsonb(notifications) as item`,
        [id],
      );
      if (!notification) throw new HttpError(404, "La notificación no existe");
      return { notification };
    });
  });
}
