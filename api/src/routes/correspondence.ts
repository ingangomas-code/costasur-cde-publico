import type { CorrespondenceResponse, CostasurDocument, CostasurMessage } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { requireUser } from "../lib/request.js";
import { assertVisible, idParam, items, run } from "./docs-gov-helpers.js";

/**
 * Avisos que son trabajo para quien los recibe, no comunicaciones de Costasur: «documento por
 * revisar» y «expediente para el Directorio».
 */
const WORK_ITEMS = ["document_submitted", "board_directorio"];

/**
 * Formularios del expediente que también van en Documentación (0091): la solicitud o carta de
 * autorización, el Formulario de Entrega 01.01, el de inicio de obra y el Registro de Obra 01.05.
 */
const FORM_CATEGORIES = ["autorizacion", "formulario_entrega", "inicio_obra", "registro_obra"];

// Documentación del visor (0090): documentos que emitió Costasur en el expediente (con la RLS de
// documentos) y los avisos de Costasur al usuario sobre ese expediente (solo los suyos).
export async function correspondenceRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/correspondence", async (request): Promise<CorrespondenceResponse> => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    return run(userId, async (db) => {
      await assertVisible(
        db,
        "select 1 from public.projects where id = $1",
        [id],
        "El expediente no existe",
      );
      const documents = await items<CostasurDocument>(
        db,
        `select to_jsonb(d) || jsonb_build_object(
                  'issuer', i.issuer,
                  'current_version', case when v.id is null then null
                                          else to_jsonb(v) - 'storage_path' end
                ) as item
         from public.documents d
         cross join lateral (select app.costasur_issuer(d.created_by) as issuer) i
         left join public.document_versions v on v.id = d.current_version_id
         where d.project_id = $1
           and i.issuer is not null
           and d.cde_state <> 'archive'
         order by d.created_at desc, d.id desc
         limit 100`,
        [id],
      );
      // Los formularios que presentó el expediente (no Costasur), con la RLS de documentos.
      const forms = await items<CostasurDocument>(
        db,
        `select to_jsonb(d) || jsonb_build_object(
                  'issuer', app.participant_label(d.created_by, d.project_id),
                  'current_version', case when v.id is null then null
                                          else to_jsonb(v) - 'storage_path' end
                ) as item
         from public.documents d
         left join public.document_versions v on v.id = d.current_version_id
         where d.project_id = $1
           and d.category = any ($2::text[])
           and app.costasur_issuer(d.created_by) is null
           and d.cde_state <> 'archive'
         order by d.created_at desc, d.id desc
         limit 100`,
        [id, FORM_CATEGORIES],
      );
      // El resto de lo que cada uno ve del expediente y no está en un espacio, ni lo emitió
      // Costasur, ni es un formulario (reportes, fotos, planos anteriores a los espacios…).
      const others = await items<CostasurDocument>(
        db,
        `select to_jsonb(d) || jsonb_build_object(
                  'issuer', app.participant_label(d.created_by, d.project_id),
                  'current_version', case when v.id is null then null
                                          else to_jsonb(v) - 'storage_path' end
                ) as item
         from public.documents d
         left join public.document_versions v on v.id = d.current_version_id
         where d.project_id = $1
           and d.slot_key is null
           and d.category <> all ($2::text[])
           and app.costasur_issuer(d.created_by) is null
           and d.cde_state <> 'archive'
         order by d.created_at desc, d.id desc
         limit 100`,
        [id, FORM_CATEGORIES],
      );
      const messages = await items<CostasurMessage>(
        db,
        `select jsonb_build_object(
                  'id', n.id, 'project_id', n.project_id,
                  'notification_type', n.notification_type, 'title', n.title, 'body', n.body,
                  'read_at', n.read_at, 'created_at', n.created_at
                ) as item
         from public.notifications n
         where n.user_id = app.current_user_id()
           and n.project_id = $1
           and n.notification_type <> all ($2::text[])
         order by n.created_at desc, n.id desc
         limit 100`,
        [id, WORK_ITEMS],
      );
      return { documents, forms, others, messages };
    });
  });
}
