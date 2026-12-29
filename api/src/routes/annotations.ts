import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { HttpError, requireUser } from "../lib/request.js";
import { assertVisible, idParam, item, items, run } from "./docs-gov-helpers.js";

type Json = Record<string, unknown>;

const ANNOTATION_TYPES = ["comment", "highlight", "rectangle", "note", "marker"] as const;
const VISIBILITIES = ["internal", "project_members", "published"] as const;
const STATUSES = ["open", "resolved", "archived"] as const;

// Coordenadas relativas a la página (el visor decide la escala); acotadas por numeric(10,4).
const coordinate = z.number().min(-100000).max(100000).nullable().optional();

const createBody = z.object({
  pageNumber: z.number().int().min(1).max(100000).default(1),
  annotationType: z.enum(ANNOTATION_TYPES),
  x: coordinate,
  y: coordinate,
  width: coordinate,
  height: coordinate,
  content: z.string().trim().max(5000).nullable().optional(),
  visibility: z.enum(VISIBILITIES).default("internal"),
});

const patchBody = z
  .object({
    status: z.enum(STATUSES).optional(),
    content: z.string().trim().max(5000).nullable().optional(),
    visibility: z.enum(VISIBILITIES).optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: "Indica al menos un campo: status, content o visibility",
  });

const listQuery = z.object({ page: z.coerce.number().int().min(1).optional() });

// Numéricos como number y nombre del autor (si el perfil es visible por RLS).
const ANNOTATION_JSON = `
  to_jsonb(a) || jsonb_build_object(
    'x', a.x::float8, 'y', a.y::float8, 'width', a.width::float8, 'height', a.height::float8,
    'author_name', au.display_name
  )`;

const replyBody = z.object({ content: z.string().trim().min(1).max(5000) });

// [0091] Hilo de un comentario: su versión, la firma por área o papel (sin datos de la persona)
// y sus respuestas (la RLS de document_annotation_replies sigue a la del comentario).
const THREAD_JSON = `
  to_jsonb(a) || jsonb_build_object(
    'x', a.x::float8, 'y', a.y::float8, 'width', a.width::float8, 'height', a.height::float8,
    'author_name', null,
    'author_label', app.participant_label(a.author_id, d.project_id),
    'version_number', v.version_number,
    'replies', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'annotation_id', r.annotation_id, 'author_id', r.author_id,
               'author_label', app.participant_label(r.author_id, d.project_id),
               'content', r.content, 'created_at', r.created_at
             ) order by r.created_at, r.id)
      from public.document_annotation_replies r
      where r.annotation_id = a.id
    ), '[]'::jsonb)
  )`;

export async function annotationRoutes(app: FastifyInstance) {
  // Comentarios de todas las versiones de un documento, con sus respuestas (visor, 0091).
  app.get("/api/documents/:id/annotations", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    return run(userId, async (db) => {
      await assertVisible(
        db,
        "select 1 from public.documents where id = $1",
        [id],
        "El documento no existe",
      );
      const annotations = await items<Json>(
        db,
        `select ${THREAD_JSON} as item
         from public.document_annotations a
         join public.document_versions v on v.id = a.document_version_id
         join public.documents d on d.id = v.document_id
         where v.document_id = $1
         order by v.version_number desc, a.page_number, a.created_at, a.id
         limit 1000`,
        [id],
      );
      return { annotations };
    });
  });

  // Responder un comentario abierto: el arquitecto, el contratista y Costasur; el propietario no.
  app.post("/api/annotations/:id/replies", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const body = replyBody.parse(request.body);
    const created = await run(userId, async (db) => {
      await assertVisible(
        db,
        "select 1 from public.document_annotations where id = $1",
        [id],
        "El comentario no existe",
      );
      // RLS (document_annotation_replies_insert): autor = usuario, comentario abierto, no propietario.
      return item<Json>(
        db,
        `with created as (
           insert into public.document_annotation_replies (annotation_id, author_id, content)
           values ($1, $2, $3)
           returning *
         )
         select jsonb_build_object(
                  'id', r.id, 'annotation_id', r.annotation_id, 'author_id', r.author_id,
                  'author_label', app.participant_label(r.author_id, app.project_of_annotation(r.annotation_id)),
                  'content', r.content, 'created_at', r.created_at
                ) as item
         from created r`,
        [id, userId, body.content],
      );
    });
    reply.code(201);
    return { reply: created };
  });

  app.get("/api/document-versions/:id/annotations", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const { page } = listQuery.parse(request.query);
    return run(userId, async (db) => {
      await assertVisible(
        db,
        "select 1 from public.document_versions where id = $1",
        [id],
        "La versión no existe",
      );
      const annotations = await items<Json>(
        db,
        `select ${ANNOTATION_JSON} as item
         from public.document_annotations a
         left join public.profiles au on au.id = a.author_id
         where a.document_version_id = $1 and ($2::int is null or a.page_number = $2)
         order by a.page_number, a.created_at, a.id
         limit 1000`,
        [id, page ?? null],
      );
      return { annotations };
    });
  });

  app.post("/api/document-versions/:id/annotations", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const body = createBody.parse(request.body);
    const annotation = await run(userId, async (db) => {
      await assertVisible(
        db,
        "select 1 from public.document_versions where id = $1",
        [id],
        "La versión no existe",
      );
      // RLS (document_annotations_insert): autor = usuario actual y miembro interno del expediente.
      return item<Json>(
        db,
        `with created as (
           insert into public.document_annotations (
             document_version_id, author_id, page_number, annotation_type,
             x, y, width, height, content, visibility
           ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           returning *
         )
         select ${ANNOTATION_JSON} as item
         from created a
         left join public.profiles au on au.id = a.author_id`,
        [
          id,
          userId,
          body.pageNumber,
          body.annotationType,
          body.x ?? null,
          body.y ?? null,
          body.width ?? null,
          body.height ?? null,
          body.content || null,
          body.visibility,
        ],
      );
    });
    reply.code(201);
    return { annotation };
  });

  app.patch("/api/annotations/:id", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const body = patchBody.parse(request.body);
    return run(userId, async (db) => {
      await assertVisible(
        db,
        "select 1 from public.document_annotations where id = $1",
        [id],
        "La anotación no existe",
      );
      // RLS (document_annotations_update): solo el autor o el Administrador General.
      const annotation = await item<Json>(
        db,
        `with updated as (
           update public.document_annotations
           set status = coalesce($2, status),
               content = case when $3::boolean then $4 else content end,
               visibility = coalesce($5, visibility)
           where id = $1
           returning *
         )
         select ${ANNOTATION_JSON} as item
         from updated a
         left join public.profiles au on au.id = a.author_id`,
        [
          id,
          body.status ?? null,
          body.content !== undefined,
          body.content || null,
          body.visibility ?? null,
        ],
      );
      if (!annotation) throw new HttpError(403, "Solo el autor puede modificar la anotación");
      return { annotation };
    });
  });
}
