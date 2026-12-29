-- ==================================================================================
-- 0091 - Comentarios bajo el plano (decisión del autor, 30/11/2026; ADR 0021)
--
-- Nadie modifica un plano: cambia solo con una versión nueva. Sobre cada versión:
--   1. Solo Costasur (Arquitectura, los departamentos, Control de Obras… y Administración)
--      marca y comenta. El propietario, el arquitecto y el contratista no anotan.
--   2. El arquitecto y el contratista responden los comentarios (y Costasur también). Una
--      respuesta nunca se edita ni se borra.
--   2b. El propietario ve los planos y su estado, no la conversación de la revisión: no lee
--      ni escribe respuestas (decisión del autor, 30/11/2026). Los comentarios nuevos se
--      publican para los miembros del expediente (`project_members`), no para el propietario.
--   3. Quien firma un comentario o una respuesta se muestra por su área o su papel en el
--      expediente («Dpto. de Arquitectura», «Arquitecto»…), nunca con datos de la persona.
-- ==================================================================================

-- --- 1. Quién marca y comenta: Costasur -------------------------------------------

create function app.comments_as_costasur(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.is_admin() or exists (
    select 1 from public.project_members pm
    where pm.project_id = p_project_id
      and pm.user_id = app.current_user_id()
      and pm.status = 'active'
      and pm.membership_role not in ('propietario', 'arquitecto', 'contratista')
  )
$$;

comment on function app.comments_as_costasur(uuid) is
  'Marca y comenta los planos y documentos del expediente: Costasur (no propietario, arquitecto ni contratista). 0091.';

grant execute on function app.comments_as_costasur(uuid) to cde_app;

drop policy if exists document_annotations_insert on public.document_annotations;
create policy document_annotations_insert on public.document_annotations for insert to cde_app
  with check (
    author_id = (select app.current_user_id())
    and app.can_read_version(document_version_id)
    and app.comments_as_costasur(app.project_of_version(document_version_id))
  );

-- --- 2. Respuestas ------------------------------------------------------------------

create table public.document_annotation_replies (
  id uuid primary key default gen_random_uuid(),
  annotation_id uuid not null references public.document_annotations (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete restrict,
  content text not null check (char_length(btrim(content)) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index document_annotation_replies_annotation_idx
  on public.document_annotation_replies (annotation_id, created_at, id);
create index document_annotation_replies_author_idx
  on public.document_annotation_replies (author_id);

comment on table public.document_annotation_replies is
  'Respuestas a un comentario o marca de un plano o documento (0091). No se editan ni se borran.';

-- Expediente de una anotación (sin pasar por la RLS: solo devuelve el id).
create function app.project_of_annotation(p_annotation_id uuid) returns uuid
language sql stable security definer set search_path = public, app
as $$
  select app.project_of_version(a.document_version_id)
  from public.document_annotations a
  where a.id = p_annotation_id
$$;

grant execute on function app.project_of_annotation(uuid) to cde_app;

alter table public.document_annotation_replies enable row level security;

-- Se leen junto con el comentario: quien lo ve (RLS de document_annotations) ve sus respuestas,
-- salvo el propietario, que no participa en la conversación de la revisión.
create policy document_annotation_replies_read on public.document_annotation_replies
  for select to cde_app
  using (
    exists (select 1 from public.document_annotations a where a.id = annotation_id)
    and app.can_see_internal(app.project_of_annotation(annotation_id))
  );

-- Responde quien ve el comentario abierto y participa del expediente, salvo el propietario.
create policy document_annotation_replies_insert on public.document_annotation_replies
  for insert to cde_app
  with check (
    author_id = (select app.current_user_id())
    and exists (
      select 1 from public.document_annotations a
      where a.id = annotation_id and a.status = 'open'
    )
    and app.can_see_internal(app.project_of_annotation(annotation_id))
  );

grant select, insert on public.document_annotation_replies to cde_app;

-- --- 3. Firma por área o papel -----------------------------------------------------

-- Cómo se firma en el expediente: el área de Costasur (app.costasur_issuer) o el papel del
-- participante. Es security definer porque quien lee no ve los roles de los demás; nunca
-- devuelve datos de la persona.
create function app.participant_label(p_user_id uuid, p_project_id uuid) returns text
language sql stable security definer set search_path = public, app
as $$
  select coalesce(
    app.costasur_issuer(p_user_id),
    (
      select case pm.membership_role
               when 'arquitecto' then 'Arquitecto'
               when 'contratista' then 'Contratista'
               when 'propietario' then 'Propietario'
             end
      from public.project_members pm
      where pm.project_id = p_project_id and pm.user_id = p_user_id
      order by (pm.status = 'active') desc,
               array_position(array['arquitecto', 'contratista', 'propietario'], pm.membership_role)
      limit 1
    ),
    'Participante'
  )
$$;

comment on function app.participant_label(uuid, uuid) is
  'Firma de un comentario o respuesta: área de Costasur o papel en el expediente (sin datos personales). 0091.';

grant execute on function app.participant_label(uuid, uuid) to cde_app;
