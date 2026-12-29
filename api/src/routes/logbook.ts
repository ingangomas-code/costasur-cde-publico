import type { LogbookEntry, LogbookEntryResponse, LogbookResponse } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withUser } from "../db.js";
import { logbookDates } from "../lib/sql.js";
import { assertInternalAccess, assertProjectVisible } from "../lib/access.js";
import { decodeCursor, keysetParams, pageQuerySchema, toPage } from "../lib/pagination.js";
import { requireUser } from "../lib/request.js";
import { idParams, isoDate, optionalText, requiredText } from "../lib/validation.js";

// Bitacora fisica de obra. Escritura: app.add_logbook_entry (contratista o Control,
// solo en obra activa). El avance fisico del expediente lo actualiza un trigger.

const LIST_SQL = `
  select l.*, ${logbookDates("l")}, l.entry_date::text as cursor_key, pf.display_name as author_name
  from public.logbook_entries l
  left join public.profiles pf on pf.id = l.author_id
  where l.project_id = $1
    and ($2::text is null or (l.entry_date, l.id) < ($2::text::date, $3::uuid))
  order by l.entry_date desc, l.id desc
  limit $4
`;

const createSchema = z.object({
  entryDate: isoDate.optional(),
  progressPercent: z.number().min(0).max(100).optional(),
  title: requiredText(200),
  description: requiredText(8000),
  weather: optionalText(120),
});

export async function logbookRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/logbook", async (request): Promise<LogbookResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { limit, cursor } = pageQuerySchema.parse(request.query);
    const rows = await withUser(userId, async (db) => {
      await assertInternalAccess(db, id);
      const result = await db.query<LogbookEntry & { cursor_key: string }>(LIST_SQL, [
        id,
        ...keysetParams(decodeCursor(cursor), limit),
      ]);
      return result.rows;
    });
    const page = toPage(rows, limit);
    return { entries: page.items, nextCursor: page.nextCursor };
  });

  app.post("/api/projects/:id/logbook", async (request, reply): Promise<LogbookEntryResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = createSchema.parse(request.body);
    const entry = await withUser(userId, async (db) => {
      await assertProjectVisible(db, id);
      const result = await db.query<LogbookEntry>(
        `select l.*, ${logbookDates("l")} from app.add_logbook_entry($1, $2, $3, $4, $5, $6) l`,
        [
          id,
          input.entryDate ?? null,
          input.progressPercent ?? null,
          input.title,
          input.description,
          input.weather ?? null,
        ],
      );
      return result.rows[0] as LogbookEntry;
    });
    reply.code(201);
    return { entry };
  });
}
