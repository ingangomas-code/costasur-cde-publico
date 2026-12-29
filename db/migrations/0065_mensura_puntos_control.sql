-- ==================================================================================
-- 0065 - Mensura: puntos de control obligatorios (R3.2)
--
-- Lista unida (I9, kb → mensura): límites + NPT, zapata en cal, excavación y relleno, losas,
-- techo y niveles; aparte, la validación del acceso vehicular (Manual §5.3).
--
-- El contratista solicita cada punto con 10 días hábiles de antelación (kb → calendario). Con
-- menos antelación se avisa y se deja solicitar (G1). Mensura confirma la fecha (crea la
-- inspección topográfica y la actividad en el calendario) y registra el resultado. Si Mensura
-- no confirma en 10 días hábiles, el contratista escala y Control de Obras registra la
-- autorización para proceder (Manual §6).
-- ==================================================================================

-- Fecha a n días hábiles (lunes a viernes) de otra.
create function internal.add_business_days(p_from date, p_days integer) returns date
language sql immutable parallel safe
as $$
  select d::date from generate_series(p_from + 1, p_from + p_days * 2 + 14, interval '1 day') d
  where extract(isodow from d) < 6
  order by d
  offset greatest(p_days, 1) - 1 limit 1
$$;

create function internal.survey_notice_days() returns integer
language sql stable security definer set search_path = kb
as $$
  select coalesce((select (value ->> 'mensura_antelacion_dias_habiles')::integer
                     from kb.settings where key = 'calendario'), 10)
$$;

-- Puntos de control que aplican al expediente, en orden de obra.
create function internal.survey_points(p_project_id uuid)
returns table (checkpoint_key text, name text, source text, separate boolean, sort integer)
language sql stable security definer set search_path = public, kb
as $$
  select p ->> 'clave', p ->> 'nombre', p ->> 'fuente', coalesce((p ->> 'aparte')::boolean, false),
         ord::integer
  from kb.settings s, jsonb_array_elements(s.value -> 'puntos') with ordinality as x(p, ord)
  where s.key = 'mensura'
    and (p -> 'tipos') ? (select project_type from public.projects where id = p_project_id)
  order by ord
$$;

-- Mensura del expediente: persona con rol mensura y miembro por su departamento.
create function internal.is_survey_team(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.is_admin() or (app.has_role('mensura') and exists (
    select 1 from public.project_members pm join public.departments d on d.id = pm.department_id
    where pm.project_id = p_project_id and pm.user_id = app.current_user_id()
      and pm.status = 'active' and d.slug = 'mensura'
  ))
$$;

create table public.survey_requests (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  checkpoint_key text not null check (checkpoint_key ~ '^[a-z_]{2,40}$'),
  status text not null default 'solicitada' check (status in (
    'solicitada', 'programada', 'realizada', 'autorizada', 'cancelada'
  )),
  requested_by uuid references public.profiles (id) on delete set null,
  requested_at timestamptz not null default now(),
  requested_for date not null,
  details text not null check (char_length(btrim(details)) between 5 and 2000),
  -- Pedida con menos de 10 días hábiles: se avisa y se deja (G1).
  short_notice boolean not null default false,
  -- Mensura debe confirmar a más tardar en esta fecha (10 días hábiles desde la solicitud).
  response_due date not null,
  scheduled_on date,
  scheduled_by uuid references public.profiles (id) on delete set null,
  inspection_id uuid references public.inspections (id) on delete set null,
  activity_id uuid references public.calendar_activities (id) on delete set null,
  result text check (result in ('conforme', 'con_observaciones', 'no_conforme')),
  result_by uuid references public.profiles (id) on delete set null,
  result_at timestamptz,
  findings text check (char_length(findings) <= 2000),
  escalated_by uuid references public.profiles (id) on delete set null,
  escalated_at timestamptz,
  escalation_note text check (char_length(escalation_note) <= 1000),
  proceed_by uuid references public.profiles (id) on delete set null,
  proceed_at timestamptz,
  proceed_note text check (char_length(proceed_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint survey_requests_result_done check ((status = 'realizada') = (result is not null))
);
-- Una sola solicitud abierta por punto.
create unique index survey_requests_open_idx on public.survey_requests (project_id, checkpoint_key)
  where status in ('solicitada', 'programada');
create index survey_requests_project_idx on public.survey_requests (project_id, created_at desc, id desc);
create index survey_requests_status_idx on public.survey_requests (status, response_due);
create index survey_requests_requested_by_idx on public.survey_requests (requested_by);
create index survey_requests_scheduled_by_idx on public.survey_requests (scheduled_by);
create index survey_requests_inspection_idx on public.survey_requests (inspection_id);
create index survey_requests_activity_idx on public.survey_requests (activity_id);
create index survey_requests_result_by_idx on public.survey_requests (result_by);
create index survey_requests_escalated_by_idx on public.survey_requests (escalated_by);
create index survey_requests_proceed_by_idx on public.survey_requests (proceed_by);
create trigger survey_requests_updated before update on public.survey_requests
  for each row execute function internal.set_updated_at();

alter table public.survey_requests enable row level security;
create policy survey_requests_read on public.survey_requests for select to cde_app
  using (app.can_access_project(project_id));
grant select on public.survey_requests to cde_app;

-- Estado de un punto a partir de su última solicitud.
create function internal.survey_state(p_row public.survey_requests) returns text
language sql stable
as $$
  select case
    when p_row.id is null or p_row.status = 'cancelada' then 'pendiente'
    when p_row.status = 'solicitada' and p_row.escalated_at is not null then 'escalada'
    when p_row.status = 'solicitada' and current_date > p_row.response_due then 'sin_confirmar'
    when p_row.status = 'solicitada' then 'solicitada'
    when p_row.status = 'programada' then 'programada'
    when p_row.status = 'autorizada' then 'autorizada'
    when p_row.result = 'no_conforme' then 'no_conforme'
    else 'verificada'
  end
$$;

-- El contratista (o Control de Obras) solicita un punto de control.
create function app.request_survey(
  p_project_id uuid, p_checkpoint text, p_requested_for date, p_details text
) returns public.survey_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.survey_requests;
  v_last public.survey_requests;
  v_name text;
  v_days integer := internal.survey_notice_days();
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.has_project_role(p_project_id, 'contratista') or app.is_control(p_project_id)) then
    raise exception 'Las inspecciones de mensura las solicita el contratista' using errcode = '42501';
  end if;
  if app.project_phase(p_project_id) <> 'obra_activa' then
    raise exception 'Las inspecciones de mensura se solicitan con la obra activa' using errcode = 'CDE01';
  end if;
  select name into v_name from internal.survey_points(p_project_id) where checkpoint_key = p_checkpoint;
  if v_name is null then
    raise exception 'Ese punto de control no aplica a este trámite' using errcode = '22023';
  end if;
  if nullif(btrim(p_details), '') is null or char_length(btrim(p_details)) < 5 then
    raise exception 'Describa el trabajo a verificar (detalles, fotos o planos)' using errcode = 'CDE01';
  end if;
  if p_requested_for is null or p_requested_for <= current_date then
    raise exception 'La fecha deseada debe ser futura' using errcode = 'CDE01';
  end if;
  select * into v_last from public.survey_requests
   where project_id = p_project_id and checkpoint_key = p_checkpoint
   order by created_at desc, id desc limit 1;
  if internal.survey_state(v_last) in ('solicitada', 'sin_confirmar', 'escalada', 'programada') then
    raise exception 'Ya hay una solicitud abierta para este punto' using errcode = 'CDE01';
  end if;
  if internal.survey_state(v_last) in ('verificada', 'autorizada') then
    raise exception 'Este punto ya está verificado' using errcode = 'CDE01';
  end if;

  insert into public.survey_requests (project_id, checkpoint_key, requested_by, requested_for, details,
                                      short_notice, response_due)
  values (p_project_id, p_checkpoint, app.current_user_id(), p_requested_for, btrim(p_details),
          p_requested_for < internal.add_business_days(current_date, v_days),
          internal.add_business_days(current_date, v_days))
  returning * into v_row;
  perform internal.record_event(p_project_id, 'survey_requested', null, 'solicitada', 'survey_request',
    v_row.id, v_name, jsonb_build_object('checkpoint', p_checkpoint, 'requested_for', p_requested_for,
      'short_notice', v_row.short_notice), false);
  return v_row;
end;
$$;

-- Mensura confirma la fecha: crea la inspección topográfica y la actividad del calendario.
create function app.schedule_survey(p_request_id uuid, p_scheduled_on date)
returns public.survey_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.survey_requests;
  v_name text;
  v_inspection uuid;
  v_activity uuid;
  v_at timestamptz := (p_scheduled_on + time '09:00')::timestamptz;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.survey_requests where id = p_request_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La solicitud no existe' using errcode = 'CDE04';
  end if;
  if not internal.is_survey_team(v_row.project_id) then
    raise exception 'Solo Mensura programa las inspecciones topográficas' using errcode = '42501';
  end if;
  if v_row.status <> 'solicitada' then
    raise exception 'La solicitud ya no está pendiente de fecha' using errcode = 'CDE01';
  end if;
  if p_scheduled_on is null or p_scheduled_on < current_date then
    raise exception 'La fecha de la inspección no puede estar en el pasado' using errcode = 'CDE01';
  end if;
  select name into v_name from internal.survey_points(v_row.project_id) where checkpoint_key = v_row.checkpoint_key;

  insert into public.inspections (project_id, inspection_type, inspector_id, scheduled_at, status, findings)
  values (v_row.project_id, 'topografica', app.current_user_id(), v_at, 'scheduled', null)
  returning id into v_inspection;
  insert into public.calendar_activities (project_id, department_id, organizer_id, inspection_id,
    activity_type, title, description, starts_at, ends_at, location, visibility)
  values (v_row.project_id, (select id from public.departments where slug = 'mensura'),
    app.current_user_id(), v_inspection, 'inspeccion',
    left(format('Mensura · %s · %s', v_name,
      (select project_code from public.projects where id = v_row.project_id)), 160),
    v_row.details, v_at, v_at + interval '2 hours', 'En la obra', 'participants')
  returning id into v_activity;
  insert into public.calendar_activity_participants (activity_id, user_id, participant_role, added_by)
  select v_activity, u, case when u = app.current_user_id() then 'organizer' else 'attendee' end,
         app.current_user_id()
  from (select distinct unnest(array[app.current_user_id(), v_row.requested_by]) u) x
  where u is not null
  on conflict (activity_id, user_id) do nothing;

  update public.survey_requests
     set status = 'programada', scheduled_on = p_scheduled_on, scheduled_by = app.current_user_id(),
         inspection_id = v_inspection, activity_id = v_activity
   where id = p_request_id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'survey_scheduled', 'solicitada', 'programada',
    'survey_request', v_row.id, v_name,
    jsonb_build_object('scheduled_on', p_scheduled_on, 'extraordinary', p_scheduled_on > v_row.response_due), false);
  return v_row;
end;
$$;

-- Mensura registra el resultado. No conforme: el contratista corrige y vuelve a solicitar.
create function app.record_survey_result(p_request_id uuid, p_result text, p_findings text)
returns public.survey_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.survey_requests;
  v_name text;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.survey_requests where id = p_request_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La solicitud no existe' using errcode = 'CDE04';
  end if;
  if not internal.is_survey_team(v_row.project_id) then
    raise exception 'Solo Mensura registra el resultado de la inspección' using errcode = '42501';
  end if;
  if p_result not in ('conforme', 'con_observaciones', 'no_conforme') then
    raise exception 'Resultado inválido' using errcode = '22023';
  end if;
  if v_row.status <> 'programada' then
    raise exception 'Primero se programa la inspección' using errcode = 'CDE01';
  end if;
  if v_row.scheduled_on > current_date then
    raise exception 'La inspección está programada para el %', to_char(v_row.scheduled_on, 'DD/MM/YYYY')
      using errcode = 'CDE01';
  end if;
  if p_result <> 'conforme' and nullif(btrim(p_findings), '') is null then
    raise exception 'Indique las observaciones de la inspección' using errcode = 'CDE01';
  end if;
  select name into v_name from internal.survey_points(v_row.project_id) where checkpoint_key = v_row.checkpoint_key;

  update public.inspections
     set status = 'completed', completed_at = now(), findings = nullif(btrim(p_findings), '')
   where id = v_row.inspection_id;
  update public.calendar_activities set status = 'completed'
   where id = v_row.activity_id and status = 'scheduled';
  update public.survey_requests
     set status = 'realizada', result = p_result, result_by = app.current_user_id(), result_at = now(),
         findings = nullif(btrim(p_findings), '')
   where id = p_request_id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'survey_result', 'programada', p_result, 'survey_request',
    v_row.id, coalesce(nullif(btrim(p_findings), ''), v_name),
    jsonb_build_object('checkpoint', v_row.checkpoint_key, 'result', p_result), true);
  return v_row;
end;
$$;

-- Sin confirmación en 10 días hábiles, el contratista escala (pide autorización para proceder).
create function app.escalate_survey(p_request_id uuid, p_note text) returns public.survey_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.survey_requests;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.survey_requests where id = p_request_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La solicitud no existe' using errcode = 'CDE04';
  end if;
  if not (app.is_admin() or app.has_project_role(v_row.project_id, 'contratista')) then
    raise exception 'La autorización para proceder la pide el contratista' using errcode = '42501';
  end if;
  if internal.survey_state(v_row) <> 'sin_confirmar' then
    raise exception 'Solo se escala una solicitud sin confirmar después de % días hábiles',
      internal.survey_notice_days() using errcode = 'CDE01';
  end if;
  update public.survey_requests
     set escalated_by = app.current_user_id(), escalated_at = now(), escalation_note = nullif(btrim(p_note), '')
   where id = p_request_id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'survey_escalated', 'solicitada', 'escalada',
    'survey_request', v_row.id, nullif(btrim(p_note), ''),
    jsonb_build_object('checkpoint', v_row.checkpoint_key), false);
  return v_row;
end;
$$;

-- Control de Obras registra la autorización formal para proceder sin la inspección.
create function app.authorize_survey_proceed(p_request_id uuid, p_note text)
returns public.survey_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.survey_requests;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.survey_requests where id = p_request_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La solicitud no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(v_row.project_id) then
    raise exception 'La autorización para proceder la registra Control de Obras' using errcode = '42501';
  end if;
  if internal.survey_state(v_row) <> 'escalada' then
    raise exception 'Solo se autoriza una solicitud escalada por falta de confirmación' using errcode = 'CDE01';
  end if;
  if nullif(btrim(p_note), '') is null then
    raise exception 'Indique las condiciones de la autorización' using errcode = 'CDE01';
  end if;
  update public.survey_requests
     set status = 'autorizada', proceed_by = app.current_user_id(), proceed_at = now(),
         proceed_note = btrim(p_note)
   where id = p_request_id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'survey_proceed_authorized', 'escalada', 'autorizada',
    'survey_request', v_row.id, btrim(p_note), jsonb_build_object('checkpoint', v_row.checkpoint_key), true);
  return v_row;
end;
$$;

-- Puntos que faltan por verificar o autorizar (para el cierre de obra, R4.1).
create function internal.survey_missing(p_project_id uuid) returns text[]
language sql stable security definer set search_path = public, app, internal
as $$
  select coalesce(array_agg(format('Mensura: %s', pt.name) order by pt.sort), '{}')
  from internal.survey_points(p_project_id) pt
  where internal.survey_state((
    select r from public.survey_requests r
    where r.project_id = p_project_id and r.checkpoint_key = pt.checkpoint_key
    order by r.created_at desc, r.id desc limit 1
  )) not in ('verificada', 'autorizada')
$$;

-- Estado de los puntos del expediente para la UI.
create function app.survey_status(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_days integer := internal.survey_notice_days();
begin
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  return jsonb_build_object(
    'notice_days', v_days,
    'earliest_date', internal.add_business_days(current_date, v_days),
    'points', coalesce((
      select jsonb_agg(jsonb_build_object(
        'checkpoint_key', pt.checkpoint_key,
        'name', pt.name,
        'source', pt.source,
        'separate', pt.separate,
        'state', internal.survey_state(l.last),
        'request', case when (l.last).id is null then null else jsonb_build_object(
          'id', (l.last).id, 'status', (l.last).status, 'requested_at', (l.last).requested_at,
          'requested_for', (l.last).requested_for, 'details', (l.last).details,
          'short_notice', (l.last).short_notice, 'response_due', (l.last).response_due,
          'business_days_left', case when (l.last).status = 'solicitada'
            then internal.business_days(now(), ((l.last).response_due)::timestamptz)
                 - case when current_date > (l.last).response_due
                        then internal.business_days(((l.last).response_due)::timestamptz, now()) else 0 end
            end,
          'scheduled_on', (l.last).scheduled_on,
          'extraordinary', (l.last).scheduled_on > (l.last).response_due,
          'result', (l.last).result, 'result_at', (l.last).result_at, 'findings', (l.last).findings,
          'escalated_at', (l.last).escalated_at, 'escalation_note', (l.last).escalation_note,
          'proceed_at', (l.last).proceed_at, 'proceed_note', (l.last).proceed_note) end
      ) order by pt.sort)
      from internal.survey_points(p_project_id) pt
      left join lateral (
        select r from public.survey_requests r
        where r.project_id = p_project_id and r.checkpoint_key = pt.checkpoint_key
        order by r.created_at desc, r.id desc limit 1
      ) l(last) on true
    ), '[]'::jsonb),
    'missing', to_jsonb(internal.survey_missing(p_project_id))
  );
end;
$$;

-- Agenda de Mensura (U6): solicitudes abiertas de los expedientes visibles, con el plazo.
create function app.survey_agenda()
returns table (
  request_id uuid, project_id uuid, project_code text, checkpoint_key text, checkpoint_name text,
  state text, requested_at timestamptz, requested_for date, response_due date,
  business_days_left integer, scheduled_on date, short_notice boolean
)
language sql stable security definer set search_path = public, app, internal
as $$
  select r.id, r.project_id, pr.project_code, r.checkpoint_key, pt.name, internal.survey_state(r),
         r.requested_at, r.requested_for, r.response_due,
         case when r.status = 'solicitada'
              then internal.business_days(now(), r.response_due::timestamptz)
                   - case when current_date > r.response_due
                          then internal.business_days(r.response_due::timestamptz, now()) else 0 end
         end,
         r.scheduled_on, r.short_notice
  from public.survey_requests r
  join public.projects pr on pr.id = r.project_id
  left join lateral (
    select p.name from internal.survey_points(r.project_id) p where p.checkpoint_key = r.checkpoint_key
  ) pt on true
  where r.status in ('solicitada', 'programada')
    and app.current_user_id() is not null
    and (app.is_admin() or app.has_role('mensura') or app.has_role('control_obras'))
    and app.can_access_project(r.project_id)
  order by (r.status = 'programada'), r.response_due, r.requested_at, r.id
$$;

revoke all on function app.request_survey(uuid, text, date, text) from public;
revoke all on function app.schedule_survey(uuid, date) from public;
revoke all on function app.record_survey_result(uuid, text, text) from public;
revoke all on function app.escalate_survey(uuid, text) from public;
revoke all on function app.authorize_survey_proceed(uuid, text) from public;
revoke all on function app.survey_status(uuid) from public;
revoke all on function app.survey_agenda() from public;
grant execute on function app.request_survey(uuid, text, date, text) to cde_app;
grant execute on function app.schedule_survey(uuid, date) to cde_app;
grant execute on function app.record_survey_result(uuid, text, text) to cde_app;
grant execute on function app.escalate_survey(uuid, text) to cde_app;
grant execute on function app.authorize_survey_proceed(uuid, text) to cde_app;
grant execute on function app.survey_status(uuid) to cde_app;
grant execute on function app.survey_agenda() to cde_app;
