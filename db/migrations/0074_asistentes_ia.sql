-- ==================================================================================
-- 0074 - Asistentes de IA (R5; ADR 0013)
--
--   R5.1 Revisor del takeoff: Arquitectura pide una lectura asistida del Formulario de Entrega y
--        su takeoff; la IA explica cada aviso con cita (documento, sección, página) de la
--        normativa de kb. NO decide: queda guardada como apoyo, solo para Arquitectura y Gobernanza.
--   R5.2 Asistente del propietario: chat que responde con los datos del propio propietario y la
--        normativa, y prepara borradores en un espacio aislado que Costasur no ve. NUNCA somete:
--        el propietario abre el trámite él mismo, con la vía de siempre.
--   Uso: cada llamada queda registrada con sus tokens y su costo estimado (tope diario en la API).
-- ==================================================================================

-- ---------------------------------------------------------------- Uso (auditoría y tope)
create table public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  feature text not null check (feature in ('revision_takeoff', 'asistente_propietario')),
  project_id uuid references public.projects (id) on delete set null,
  model text not null check (char_length(model) <= 80),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cache_read_tokens integer not null default 0 check (cache_read_tokens >= 0),
  cache_write_tokens integer not null default 0 check (cache_write_tokens >= 0),
  cost_usd numeric(10, 4) not null default 0 check (cost_usd >= 0),
  stop_reason text check (char_length(stop_reason) <= 40),
  created_at timestamptz not null default now()
);
create index ai_usage_user_idx on public.ai_usage (user_id, created_at desc);
create index ai_usage_project_idx on public.ai_usage (project_id);
create index ai_usage_created_idx on public.ai_usage (created_at desc);
alter table public.ai_usage enable row level security;
create policy ai_usage_read on public.ai_usage for select to cde_app
  using (user_id = app.current_user_id() or app.can_govern());
grant select on public.ai_usage to cde_app;

create function app.record_ai_usage(
  p_feature text, p_project_id uuid, p_model text, p_input integer, p_output integer,
  p_cache_read integer, p_cache_write integer, p_cost numeric, p_stop_reason text
) returns void
language sql security definer set search_path = public, app
as $$
  insert into public.ai_usage (user_id, feature, project_id, model, input_tokens, output_tokens,
                               cache_read_tokens, cache_write_tokens, cost_usd, stop_reason)
  select app.current_user_id(), p_feature, p_project_id, p_model, coalesce(p_input, 0), coalesce(p_output, 0),
         coalesce(p_cache_read, 0), coalesce(p_cache_write, 0), coalesce(p_cost, 0), p_stop_reason
  where app.current_user_id() is not null
$$;

-- Gasto de hoy (todo el CDE) y llamadas de hoy de quien pide: para el tope de la API.
create function app.ai_usage_today() returns jsonb
language sql stable security definer set search_path = public, app
as $$
  select jsonb_build_object(
    'spent_usd', coalesce((select sum(cost_usd) from public.ai_usage
                           where created_at >= date_trunc('day', now())), 0),
    'my_calls', (select count(*) from public.ai_usage
                 where user_id = app.current_user_id() and created_at >= date_trunc('day', now())))
$$;

-- ---------------------------------------------------------------- R5.1 Revisión asistida del takeoff
create table public.ai_takeoff_reviews (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  requested_by uuid references public.profiles (id) on delete set null,
  model text not null,
  summary text not null check (char_length(summary) <= 4000),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  created_at timestamptz not null default now()
);
create index ai_takeoff_reviews_project_idx on public.ai_takeoff_reviews (project_id, created_at desc, id desc);
create index ai_takeoff_reviews_requested_by_idx on public.ai_takeoff_reviews (requested_by);
alter table public.ai_takeoff_reviews enable row level security;
-- Apoyo interno de la revisión: Arquitectura del expediente y Gobernanza (no el propietario).
create policy ai_takeoff_reviews_read on public.ai_takeoff_reviews for select to cde_app
  using (internal.is_design_reviewer(project_id) or app.is_governance());
grant select on public.ai_takeoff_reviews to cde_app;

create function app.can_request_ai_review(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, app, internal
as $$ select app.can_access_project(p_project_id) and internal.is_design_reviewer(p_project_id) $$;

create function app.save_ai_takeoff_review(p_project_id uuid, p_model text, p_summary text, p_items jsonb)
returns public.ai_takeoff_reviews
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.ai_takeoff_reviews;
begin
  if not app.can_request_ai_review(p_project_id) then
    raise exception 'La revisión asistida la pide Arquitectura' using errcode = '42501';
  end if;
  insert into public.ai_takeoff_reviews (project_id, requested_by, model, summary, items)
  values (p_project_id, app.current_user_id(), p_model, left(p_summary, 4000), coalesce(p_items, '[]'::jsonb))
  returning * into v_row;
  perform internal.record_event(p_project_id, 'ai_takeoff_review', null, null, 'ai_takeoff_review', v_row.id,
    null, jsonb_build_object('items', jsonb_array_length(v_row.items), 'model', p_model), false);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------- R5.2 Borradores del propietario
-- Espacio aislado: solo su autor lo ve (ni Costasur ni Administración). No es un expediente.
create table public.ai_owner_drafts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  property_id uuid references public.properties (id) on delete set null,
  project_type text,
  title text not null check (char_length(btrim(title)) between 3 and 160),
  notes text check (char_length(notes) <= 4000),
  status text not null default 'borrador' check (status in ('borrador', 'descartado')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ai_owner_drafts_owner_idx on public.ai_owner_drafts (owner_id, created_at desc);
create index ai_owner_drafts_property_idx on public.ai_owner_drafts (property_id);
alter table public.ai_owner_drafts enable row level security;
create policy ai_owner_drafts_read on public.ai_owner_drafts for select to cde_app
  using (owner_id = app.current_user_id());
grant select on public.ai_owner_drafts to cde_app;

create function app.save_owner_draft(p_property_id uuid, p_project_type text, p_title text, p_notes text)
returns public.ai_owner_drafts
language plpgsql security definer set search_path = public, app
as $$
declare
  v_row public.ai_owner_drafts;
begin
  if app.current_user_id() is null or not app.has_role('propietario') then
    raise exception 'Los borradores son del propietario' using errcode = '42501';
  end if;
  if p_property_id is not null and not exists (
       select 1 from public.properties p where p.id = p_property_id and p.owner_user_id = app.current_user_id()) then
    raise exception 'Esa propiedad no es suya' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 3 and 160 then
    raise exception 'El título del borrador debe tener entre 3 y 160 caracteres' using errcode = 'CDE01';
  end if;
  if p_project_type is not null and p_project_type not in (
       'obra_nueva', 'remodelacion', 'anexo', 'demolicion', 'mantenimiento', 'paisajismo', 'paneles_solares') then
    raise exception 'Tipo de trámite inválido' using errcode = '22023';
  end if;
  if (select count(*) from public.ai_owner_drafts
       where owner_id = app.current_user_id() and status = 'borrador') >= 20 then
    raise exception 'Tiene demasiados borradores abiertos: descarte alguno' using errcode = 'CDE01';
  end if;
  insert into public.ai_owner_drafts (owner_id, property_id, project_type, title, notes)
  values (app.current_user_id(), p_property_id, p_project_type, btrim(p_title), nullif(btrim(p_notes), ''))
  returning * into v_row;
  return v_row;
end;
$$;

create function app.discard_owner_draft(p_draft_id uuid) returns public.ai_owner_drafts
language plpgsql security definer set search_path = public, app
as $$
declare
  v_row public.ai_owner_drafts;
begin
  update public.ai_owner_drafts set status = 'descartado', updated_at = now()
   where id = p_draft_id and owner_id = app.current_user_id() and status = 'borrador'
  returning * into v_row;
  if v_row.id is null then
    raise exception 'El borrador no existe' using errcode = 'CDE04';
  end if;
  return v_row;
end;
$$;

revoke all on function app.record_ai_usage(text, uuid, text, integer, integer, integer, integer, numeric, text) from public;
revoke all on function app.ai_usage_today() from public;
revoke all on function app.can_request_ai_review(uuid) from public;
revoke all on function app.save_ai_takeoff_review(uuid, text, text, jsonb) from public;
revoke all on function app.save_owner_draft(uuid, text, text, text) from public;
revoke all on function app.discard_owner_draft(uuid) from public;
grant execute on function app.record_ai_usage(text, uuid, text, integer, integer, integer, integer, numeric, text) to cde_app;
grant execute on function app.ai_usage_today() to cde_app;
grant execute on function app.can_request_ai_review(uuid) to cde_app;
grant execute on function app.save_ai_takeoff_review(uuid, text, text, jsonb) to cde_app;
grant execute on function app.save_owner_draft(uuid, text, text, text) to cde_app;
grant execute on function app.discard_owner_draft(uuid) to cde_app;
