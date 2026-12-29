-- =============================================================================
-- 0060 · Comité de Diseño → Directorio de Planificación (R2.3)
--
-- El anteproyecto completo ya no pasa directo a planos técnicos:
--   anteproyecto ─(etapa completa)→ revision_tecnica (Comité de Diseño)
--     Revisión Técnica emite la recomendación del Comité (favorable · condicionada ·
--     desfavorable). Es una recomendación: el expediente pasa siempre al Directorio.
--   → directorio (Directorio de Planificación, lo representa Administración General, D1)
--     aprobado: se publica la Carta de aprobación (carta_directorio) y se abre planos técnicos.
--     devuelto: vuelve a anteproyecto con el motivo.
-- Las sesiones salen del calendario sintético de kb ('calendario'): Comité los martes a las
-- 9:00 y Directorio el tercer jueves del mes a las 9:00 (provisional y ajustable). Cada paso
-- crea su actividad en la agenda de los responsables. Si desde la entrada al Comité pasan más
-- de 3 semanas sin decisión del Directorio, se avisa.
-- Sin carta del Directorio no hay planos técnicos (gate en la BD).
-- =============================================================================

create table public.project_board_reviews (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete restrict,
  stage text not null check (stage in ('comite', 'directorio')),
  session_at timestamptz not null,
  decision text check (decision in ('favorable', 'condicionada', 'desfavorable', 'aprobado', 'devuelto')),
  comment text,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  letter_document_id uuid references public.documents (id) on delete restrict,
  activity_id uuid references public.calendar_activities (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint project_board_reviews_decision_stage check (
    decision is null
    or (stage = 'comite' and decision in ('favorable', 'condicionada', 'desfavorable'))
    or (stage = 'directorio' and decision in ('aprobado', 'devuelto'))
  ),
  constraint project_board_reviews_letter check (
    letter_document_id is null or (stage = 'directorio' and decision = 'aprobado')
  )
);
-- Una sola revisión abierta por expediente y etapa.
create unique index project_board_reviews_open_idx
  on public.project_board_reviews (project_id, stage) where decided_at is null;
create index project_board_reviews_project_idx
  on public.project_board_reviews (project_id, created_at desc, id desc);
create index project_board_reviews_session_idx on public.project_board_reviews (stage, session_at);
create index project_board_reviews_decided_by_idx on public.project_board_reviews (decided_by);
create index project_board_reviews_letter_idx on public.project_board_reviews (letter_document_id);
create index project_board_reviews_activity_idx on public.project_board_reviews (activity_id);

alter table public.project_board_reviews enable row level security;
-- Lo ven los participantes del expediente (el propietario sabe en qué sesión está su caso).
create policy project_board_reviews_read on public.project_board_reviews for select to cde_app
  using (app.can_access_project(project_id));
grant select on public.project_board_reviews to cde_app;

-- ----------------------------------------------------------------------------------
-- Calendario sintético de las sesiones (kb.settings 'calendario', hora de Santo Domingo)
-- ----------------------------------------------------------------------------------
create function internal.weekday_number(p_name text) returns integer
language sql immutable parallel safe
as $$
  select array_position(array['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'],
                        translate(lower(trim(p_name)), 'áéíóú', 'aeiou'))
$$;

create function internal.calendar_setting(p_path text[]) returns text
language sql stable security definer set search_path = kb
as $$ select value #>> p_path from kb.settings where key = 'calendario' $$;

-- Próxima sesión del Comité de Diseño después de p_from (por defecto, martes a las 9:00).
create function internal.next_committee_session(p_from timestamptz) returns timestamptz
language sql stable security definer set search_path = internal
as $$
  with cfg as (
    select coalesce(internal.weekday_number(internal.calendar_setting(array['comite_diseno', 'dia'])), 2) as dow,
           coalesce(internal.calendar_setting(array['comite_diseno', 'hora']), '09:00')::time as at
  )
  select min(((d::date + cfg.at)::timestamp) at time zone 'America/Santo_Domingo')
  from cfg, generate_series((p_from at time zone 'America/Santo_Domingo')::date,
                            (p_from at time zone 'America/Santo_Domingo')::date + 14, interval '1 day') d
  where extract(isodow from d) = cfg.dow
    and (((d::date + cfg.at)::timestamp) at time zone 'America/Santo_Domingo') > p_from
$$;

-- Próxima sesión del Directorio después de p_from (por defecto, el tercer jueves a las 9:00).
create function internal.next_board_session(p_from timestamptz) returns timestamptz
language sql stable security definer set search_path = internal
as $$
  with cfg as (
    select coalesce(array_position(array['primer', 'segundo', 'tercer', 'cuarto'],
                      split_part(lower(internal.calendar_setting(array['directorio_planificacion', 'regla'])), ' ', 1)), 3) as nth,
           coalesce(internal.weekday_number(split_part(lower(
                      internal.calendar_setting(array['directorio_planificacion', 'regla'])), ' ', 2)), 4) as dow,
           coalesce(internal.calendar_setting(array['directorio_planificacion', 'hora']), '09:00')::time as at
  ),
  months as (
    select (date_trunc('month', p_from at time zone 'America/Santo_Domingo') + make_interval(months => n))::date as first
    from generate_series(0, 3) n
  ),
  sessions as (
    select (((m.first + ((cfg.dow - extract(isodow from m.first)::integer + 7) % 7) + (cfg.nth - 1) * 7)
              + cfg.at)::timestamp) at time zone 'America/Santo_Domingo' as at
    from months m, cfg
  )
  select min(at) from sessions where at > p_from
$$;

-- Actividad de la agenda para una sesión: la ven sus participantes.
create function internal.board_activity(
  p_project_id uuid, p_type text, p_title text, p_at timestamptz, p_participants uuid[]
) returns uuid
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_id uuid;
  v_organizer uuid := coalesce(app.current_user_id(), p_participants[1]);
begin
  if v_organizer is null then
    return null;
  end if;
  insert into public.calendar_activities (
    project_id, department_id, organizer_id, activity_type, title, description, starts_at, ends_at,
    location, visibility
  ) values (
    p_project_id, (select id from public.departments where slug = 'arquitectura'), v_organizer,
    p_type, p_title, 'Programada por el CDE según el calendario de sesiones (provisional).',
    p_at, p_at + interval '1 hour', 'Oficinas de Planificación · Casa de Campo', 'participants'
  ) returning id into v_id;
  insert into public.calendar_activity_participants (activity_id, user_id, participant_role, added_by)
  select v_id, u, case when u = v_organizer then 'organizer' else 'attendee' end, v_organizer
  from (select distinct unnest(array_append(p_participants, v_organizer)) u) x
  where u is not null
  on conflict (activity_id, user_id) do nothing;
  return v_id;
end;
$$;

-- Personas de una etapa: revisores de Arquitectura del expediente (Comité) o
-- Administración General (Directorio, D1).
create function internal.board_people(p_project_id uuid, p_stage text) returns uuid[]
language sql stable security definer set search_path = public
as $$
  select coalesce(array_agg(distinct x.id), '{}') from (
    select pm.user_id as id from public.project_members pm
      join public.user_roles ur on ur.user_id = pm.user_id and ur.is_active and ur.role_key = 'revision_tecnica'
     where p_stage = 'comite' and pm.project_id = p_project_id and pm.status = 'active'
       and pm.membership_role = 'revisor'
    union
    select ur.user_id from public.user_roles ur join public.profiles pf on pf.id = ur.user_id
     where p_stage = 'directorio' and ur.is_active and ur.role_key = 'admin_general' and pf.status = 'active'
  ) x
$$;

-- El expediente entra al Comité: sesión, actividad en la agenda y evento.
create function internal.enter_committee(p_project_id uuid) returns void
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_at timestamptz := internal.next_committee_session(now());
  v_code text := (select project_code from public.projects where id = p_project_id);
begin
  insert into public.project_board_reviews (project_id, stage, session_at, activity_id)
  values (p_project_id, 'comite', v_at,
          internal.board_activity(p_project_id, 'revision', format('Comité de Diseño · %s', v_code), v_at,
                                  internal.board_people(p_project_id, 'comite')));
  perform internal.record_event(p_project_id, 'committee_scheduled', 'anteproyecto', 'revision_tecnica',
    'project', p_project_id, null, jsonb_build_object('session_at', v_at), true);
end;
$$;

-- ----------------------------------------------------------------------------------
-- El anteproyecto completo entra al Comité (antes pasaba directo a planos técnicos).
-- Copia de 0012 con ese único cambio.
-- ----------------------------------------------------------------------------------
create or replace function internal.try_advance_stage(p_project_id uuid, p_stage text) returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
begin
  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.phase <> p_stage then
    return v_project;
  end if;
  if coalesce(array_length(internal.stage_missing(p_project_id, p_stage), 1), 0) > 0 then
    return v_project;
  end if;
  update public.projects
  set phase = case p_stage when 'anteproyecto' then 'revision_tecnica' else 'inicio_obra' end,
      operational_status = case p_stage when 'anteproyecto' then 'en_revision' else 'aprobado' end
  where id = p_project_id
  returning * into v_project;
  perform internal.record_event(p_project_id, 'stage_completed', p_stage, v_project.phase, 'project',
    p_project_id, null, jsonb_build_object('stage', p_stage), true);
  if p_stage = 'anteproyecto' then
    perform internal.enter_committee(p_project_id);
  end if;
  return v_project;
end;
$$;

-- ----------------------------------------------------------------------------------
-- Recomendación del Comité (Revisión Técnica): el expediente pasa al Directorio.
-- ----------------------------------------------------------------------------------
create function app.record_committee_recommendation(
  p_project_id uuid, p_recommendation text, p_comment text
) returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_review public.project_board_reviews;
  v_at timestamptz;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.is_admin() or (app.has_role('revision_tecnica') and app.has_project_role(p_project_id, 'revisor'))) then
    raise exception 'La recomendación del Comité la emite Revisión Técnica' using errcode = '42501';
  end if;
  if v_project.phase <> 'revision_tecnica' then
    raise exception 'El expediente no está en el Comité de Diseño' using errcode = 'CDE01';
  end if;
  if p_recommendation not in ('favorable', 'condicionada', 'desfavorable') then
    raise exception 'La recomendación es favorable, condicionada o desfavorable' using errcode = '22023';
  end if;
  if p_recommendation <> 'favorable' and nullif(trim(p_comment), '') is null then
    raise exception 'Indique las condiciones o el motivo' using errcode = 'CDE01';
  end if;

  update public.project_board_reviews
     set decision = p_recommendation, comment = nullif(trim(p_comment), ''),
         decided_by = app.current_user_id(), decided_at = now()
   where project_id = p_project_id and stage = 'comite' and decided_at is null
  returning * into v_review;
  if v_review.id is null then
    -- Expedientes que llegaron al Comité antes de 0060: se abre su revisión ahora.
    insert into public.project_board_reviews (project_id, stage, session_at, decision, comment, decided_by, decided_at)
    values (p_project_id, 'comite', now(), p_recommendation, nullif(trim(p_comment), ''), app.current_user_id(), now());
  end if;
  update public.calendar_activities set status = 'completed'
   where id = v_review.activity_id and status = 'scheduled';

  v_at := internal.next_board_session(now());
  insert into public.project_board_reviews (project_id, stage, session_at, activity_id)
  values (p_project_id, 'directorio', v_at,
          internal.board_activity(p_project_id, 'directorio',
            format('Directorio de Planificación · %s', v_project.project_code), v_at,
            internal.board_people(p_project_id, 'directorio')));

  update public.projects set phase = 'directorio' where id = p_project_id returning * into v_project;
  perform internal.record_event(p_project_id, 'committee_recommendation', 'revision_tecnica', 'directorio',
    'project', p_project_id, nullif(trim(p_comment), ''),
    jsonb_build_object('recommendation', p_recommendation, 'board_session_at', v_at), true);
  return v_project;
end;
$$;

-- ----------------------------------------------------------------------------------
-- Decisión del Directorio (Administración General, D1). Aprobar exige la Carta de
-- aprobación (documento carta_directorio del expediente), que queda publicada.
-- ----------------------------------------------------------------------------------
create function app.record_board_decision(
  p_project_id uuid, p_decision text, p_comment text, p_letter_document_id uuid
) returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_review public.project_board_reviews;
  v_letter public.documents;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.is_admin() then
    raise exception 'Decide el Directorio de Planificación (Administración General)' using errcode = '42501';
  end if;
  if v_project.phase <> 'directorio' then
    raise exception 'El expediente no está en el Directorio' using errcode = 'CDE01';
  end if;
  if p_decision not in ('aprobado', 'devuelto') then
    raise exception 'El Directorio aprueba o devuelve' using errcode = '22023';
  end if;
  if p_decision = 'devuelto' and nullif(trim(p_comment), '') is null then
    raise exception 'Indique el motivo de la devolución' using errcode = 'CDE01';
  end if;
  if p_decision = 'aprobado' then
    select * into v_letter from public.documents
     where id = p_letter_document_id and project_id = p_project_id and category = 'carta_directorio'
       and cde_state <> 'archive';
    if v_letter.id is null then
      raise exception 'Aprobar exige la Carta de aprobación del Directorio' using errcode = 'CDE01';
    end if;
    update public.document_versions
       set cde_state = 'published', reviewed_at = now(), approved_at = now()
     where id = v_letter.current_version_id;
    -- La carta es para el propietario: queda publicada y visible para él.
    update public.documents set cde_state = 'published', visible_to_owner = true where id = v_letter.id;
  end if;

  update public.project_board_reviews
     set decision = p_decision, comment = nullif(trim(p_comment), ''), decided_by = app.current_user_id(),
         decided_at = now(), letter_document_id = case when p_decision = 'aprobado' then v_letter.id end
   where project_id = p_project_id and stage = 'directorio' and decided_at is null
  returning * into v_review;
  if v_review.id is null then
    insert into public.project_board_reviews (
      project_id, stage, session_at, decision, comment, decided_by, decided_at, letter_document_id)
    values (p_project_id, 'directorio', now(), p_decision, nullif(trim(p_comment), ''),
            app.current_user_id(), now(), case when p_decision = 'aprobado' then v_letter.id end)
    returning * into v_review;
  end if;
  update public.calendar_activities set status = 'completed'
   where id = v_review.activity_id and status = 'scheduled';

  update public.projects
     set phase = case p_decision when 'aprobado' then 'planos_tecnicos' else 'anteproyecto' end,
         operational_status = 'en_revision'
   where id = p_project_id
  returning * into v_project;
  perform internal.record_event(p_project_id, 'board_decision', 'directorio', v_project.phase,
    'project', p_project_id, nullif(trim(p_comment), ''),
    jsonb_build_object('decision', p_decision, 'letter_document_id', v_letter.id), true);
  return v_project;
end;
$$;

-- Días desde la entrada al Comité (para el aviso de 3 semanas) y A6 (Comité → Directorio).
create function app.board_waiting_days(p_project_id uuid) returns integer
language sql stable security definer set search_path = public, app
as $$
  select case when app.can_access_project(p_project_id) then (
    -- Fechas de Santo Domingo en los dos lados (current_date sería la del servidor, en UTC).
    select ((now() at time zone 'America/Santo_Domingo')::date
            - (min(c.created_at) at time zone 'America/Santo_Domingo')::date)
    from public.project_board_reviews c
    where c.project_id = p_project_id and c.stage = 'comite'
      and c.created_at > coalesce((
        select max(d.decided_at) from public.project_board_reviews d
        where d.project_id = p_project_id and d.stage = 'directorio'), '-infinity')
  ) end
$$;

create function internal.board_days_average(p_since timestamptz) returns numeric
language sql stable security definer set search_path = public
as $$
  select round(avg(extract(epoch from (d.decided_at - c.created_at)) / 86400), 1)
  from public.project_board_reviews d
  join lateral (
    select c.created_at from public.project_board_reviews c
     where c.project_id = d.project_id and c.stage = 'comite' and c.created_at <= d.decided_at
     order by c.created_at desc limit 1
  ) c on true
  where d.stage = 'directorio' and d.decided_at >= p_since
$$;

-- ----------------------------------------------------------------------------------
-- Panel de Arquitectura: A6 (días del Comité al Directorio) ya se mide. Copia de 0055
-- generada; único cambio, la línea de A6.
-- ----------------------------------------------------------------------------------
create or replace function app.arquitectura_panel() returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_limit integer := internal.work_limit('revision_documental');
  v_since timestamptz := now() - interval '90 days';
  v_dept uuid := (select id from public.departments where slug = 'arquitectura');
  v_queue integer;
  v_queue_late integer;
  v_done integer;
  v_on_time integer;
  v_days numeric;
  v_returned integer;
  v_rounds numeric;
begin
  if not (app.is_admin() or app.has_role('revision_tecnica')) then
    raise exception 'Solo Administración General o Arquitectura ven este panel' using errcode = '42501';
  end if;

  select count(*), count(*) filter (where internal.business_days(dv.submitted_at) > v_limit)
    into v_queue, v_queue_late
    from public.documents d
    join public.document_versions dv on dv.id = d.current_version_id
    join public.projects pr on pr.id = d.project_id
   where dv.cde_state = 'shared' and dv.submitted_at is not null
     and pr.phase not in ('archivo', 'cierre')
     and internal.review_department(d.category) = 'arquitectura';

  select count(*),
         count(*) filter (where internal.business_days(dv.submitted_at, r.created_at) <= v_limit),
         round(avg(internal.business_days(dv.submitted_at, r.created_at)), 1),
         count(*) filter (where r.decision in ('devuelto', 'rechazado'))
    into v_done, v_on_time, v_days, v_returned
    from public.reviews r
    join public.document_versions dv on dv.id = r.document_version_id
   where r.department_id = v_dept and r.created_at >= v_since
     and r.decision in ('aprobado', 'devuelto', 'rechazado') and dv.submitted_at is not null;

  select round(avg(dv.version_number), 1) into v_rounds
    from public.documents d join public.document_versions dv on dv.id = d.current_version_id
   where d.cde_state = 'published' and dv.approved_at >= v_since
     and internal.review_department(d.category) = 'arquitectura';

  return jsonb_build_object(
    'generatedAt', now(),
    'indicators', jsonb_build_array(
      jsonb_build_object('code', 'A1', 'value', v_days),
      jsonb_build_object('code', 'A2', 'value', round(100.0 * v_on_time / nullif(v_done, 0))),
      jsonb_build_object('code', 'A3', 'value', round(100.0 * v_queue_late / nullif(v_queue, 0))),
      jsonb_build_object('code', 'A4', 'value', round(100.0 * v_returned / nullif(v_done, 0))),
      jsonb_build_object('code', 'A5', 'value', v_rounds),
      jsonb_build_object('code', 'A6', 'value', internal.board_days_average(v_since)),
      jsonb_build_object('code', 'A7', 'value', null)
    ),
    'queue', jsonb_build_object(
      'pending', v_queue,
      'overdue', v_queue_late,
      'reviewed90', v_done,
      'oldestDays', (
        select coalesce(max(internal.business_days(dv.submitted_at)), 0)
          from public.documents d
          join public.document_versions dv on dv.id = d.current_version_id
          join public.projects pr on pr.id = d.project_id
         where dv.cde_state = 'shared' and dv.submitted_at is not null
           and pr.phase not in ('archivo', 'cierre')
           and internal.review_department(d.category) = 'arquitectura'),
      'byReviewer', coalesce((
        select jsonb_agg(jsonb_build_object('name', t.name, 'pending', t.pending, 'overdue', t.overdue)
                         order by t.overdue desc, t.pending desc)
        from (select coalesce(pf.display_name, 'Sin responsable asignado') as name,
                     count(*) as pending,
                     count(*) filter (where internal.business_days(dv.submitted_at) > v_limit) as overdue
                from public.documents d
                join public.document_versions dv on dv.id = d.current_version_id
                join public.projects pr on pr.id = d.project_id
                left join public.project_reviewers rv
                  on rv.project_id = d.project_id and rv.department_id = v_dept and rv.status = 'active'
                left join public.profiles pf on pf.id = rv.reviewer_id
               where dv.cde_state = 'shared' and dv.submitted_at is not null
                 and pr.phase not in ('archivo', 'cierre')
                 and internal.review_department(d.category) = 'arquitectura'
               group by pf.display_name) t), '[]'::jsonb)
    ),
    'decisions', (
      select jsonb_build_object(
               'approved', count(*) filter (where r.decision = 'aprobado'),
               'returned', count(*) filter (where r.decision = 'devuelto'),
               'rejected', count(*) filter (where r.decision = 'rechazado'))
        from public.reviews r
       where r.department_id = v_dept and r.created_at >= v_since
         and r.decision in ('aprobado', 'devuelto', 'rechazado')),
    -- Dictámenes por semana (12 semanas): aprobados y devueltos o rechazados.
    'weekly', coalesce((
      select jsonb_agg(jsonb_build_object('week', t.week, 'approved', t.approved, 'returned', t.returned)
                       order by t.week)
      from (select date_trunc('week', r.created_at)::date as week,
                   count(*) filter (where r.decision = 'aprobado') as approved,
                   count(*) filter (where r.decision in ('devuelto', 'rechazado')) as returned
              from public.reviews r
             where r.department_id = v_dept and r.created_at >= now() - interval '84 days'
               and r.decision in ('aprobado', 'devuelto', 'rechazado')
             group by 1) t), '[]'::jsonb),
    'phases', coalesce((
      select jsonb_agg(jsonb_build_object('phase', t.phase, 'projects', t.n) order by t.ord)
      from (select pr.phase, count(*) as n,
                   array_position(array['autorizacion_inicial', 'anteproyecto', 'revision_tecnica',
                                        'directorio', 'planos_tecnicos'], pr.phase) as ord
              from public.projects pr
             where pr.phase in ('autorizacion_inicial', 'anteproyecto', 'revision_tecnica',
                                'directorio', 'planos_tecnicos')
             group by pr.phase) t), '[]'::jsonb),
    -- Planos técnicos que esperan a una disciplina: Arquitectura no cierra la etapa sin ellas.
    'disciplines', coalesce((
      select jsonb_agg(jsonb_build_object('name', t.name, 'pending', t.pending, 'overdue', t.overdue)
                       order by t.name)
      from (select dep.name,
                   count(*) as pending,
                   count(*) filter (where internal.business_days(dv.submitted_at) > v_limit) as overdue
              from public.documents d
              join public.document_versions dv on dv.id = d.current_version_id
              join public.projects pr on pr.id = d.project_id
              join public.departments dep on dep.slug = internal.review_department(d.category)
             where dv.cde_state = 'shared' and dv.submitted_at is not null
               and pr.phase = 'planos_tecnicos'
               and internal.review_department(d.category) in ('electrica', 'hidrosanitaria', 'paisajismo')
             group by dep.name) t), '[]'::jsonb)
  );
end;
$$;
