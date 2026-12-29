-- =============================================================================
-- 0055 · Indicadores de Control de Obras y de Arquitectura (ADR 0010)
--
-- Los dashboards no miden avance de obra: miden inspección y revisión. Los indicadores de
-- Control de Obras siguen el panel que su jefe lleva hoy en Excel; los de Arquitectura, su flujo de revisión de planos.
--
-- Datos nuevos:
--   * Hallazgo = incidencia; puede nacer de una inspección y tiene plazo de corrección.
--   * Hitos de la obra (puntos de control, decisión I9): ejecutados y verificados.
--   * Cartel de obra: lo verifica cada inspección.
--   * Responsable de seguimiento de cada solicitud del contratista.
-- Metas y frecuencias en kb.settings ('indicadores'): provisionales y ajustables.
-- Lo que no tiene fórmula confirmada (semáforo, ruta) se devuelve como null: no se inventa.
-- El ICC de contratistas lleva una fórmula PROVISIONAL del CDE, con pesos en kb.settings.
--
-- Jefe de departamento: departments.head_id. El jefe de Control de Obras (y Administración
-- General, jefe de todos) ve el departamento completo, su equipo de supervisores y la
-- asignación de obras; cada supervisor ve el mismo panel limitado a sus obras.
-- =============================================================================

-- Jefe de cada departamento --------------------------------------------------------
alter table public.departments
  add column head_id uuid references public.profiles (id) on delete set null;
create index departments_head_idx on public.departments (head_id);

-- Rol que corresponde a cada departamento (Arquitectura es el rol revision_tecnica).
create function internal.department_role(p_slug text) returns text
language sql immutable parallel safe
as $$ select case p_slug when 'arquitectura' then 'revision_tecnica' else p_slug end $$;

create function app.is_department_head(p_slug text) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select exists (
    select 1 from public.departments d
    join public.profiles pf on pf.id = d.head_id and pf.status = 'active'
    where d.slug = p_slug and d.head_id = app.current_user_id()
  )
$$;

-- Solo Administración General nombra al jefe; debe tener activo el rol del departamento.
create function app.set_department_head(p_slug text, p_user_id uuid) returns public.departments
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.departments;
begin
  if not app.is_admin() then
    raise exception 'Solo Administración General nombra al jefe de un departamento' using errcode = '42501';
  end if;
  if p_user_id is not null and not exists (
    select 1 from public.user_roles ur join public.profiles pf on pf.id = ur.user_id
    where ur.user_id = p_user_id and ur.is_active and pf.status = 'active'
      and ur.role_key = internal.department_role(p_slug)
  ) then
    raise exception 'El jefe debe tener activo el rol del departamento' using errcode = 'CDE01';
  end if;
  update public.departments set head_id = p_user_id where slug = p_slug returning * into v_row;
  if v_row.id is null then
    raise exception 'El departamento no existe' using errcode = 'CDE04';
  end if;
  return v_row;
end;
$$;

-- Hallazgos ----------------------------------------------------------------------
alter table public.incidents
  add column inspection_id uuid references public.inspections (id) on delete set null,
  -- Plazo de corrección: 14 días naturales (≈ 10 hábiles) si no se indica otro.
  add column due_at timestamptz not null default (now() + interval '14 days');
update public.incidents set due_at = created_at + interval '14 days';
create index incidents_inspection_idx on public.incidents (inspection_id);

-- Cartel de obra -----------------------------------------------------------------
alter table public.inspections add column site_sign_posted boolean;

-- Seguimiento de solicitudes -----------------------------------------------------
alter table public.contractor_requests
  add column follow_up_id uuid references public.profiles (id) on delete set null;
create index contractor_requests_follow_up_idx on public.contractor_requests (follow_up_id);

-- Hitos ---------------------------------------------------------------------------
create table public.milestone_catalog (
  key text primary key,
  name text not null,
  sort_order integer not null
);
insert into public.milestone_catalog (key, name, sort_order) values
  ('limites_npt', 'Replanteo de límites y NPT', 1),
  ('zapata', 'Zapata marcada en cal', 2),
  ('excavacion_relleno', 'Excavación y relleno', 3),
  ('losas', 'Losas', 4),
  ('techo_niveles', 'Techo y niveles', 5);

create table public.project_milestones (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete restrict,
  milestone_key text not null references public.milestone_catalog (key) on delete restrict,
  executed_at date not null,
  reported_by uuid references public.profiles (id) on delete set null,
  verified_at timestamptz,
  verified_inspection_id uuid references public.inspections (id) on delete set null,
  verified_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (project_id, milestone_key)
);
create index project_milestones_key_idx on public.project_milestones (milestone_key);
create index project_milestones_reported_by_idx on public.project_milestones (reported_by);
create index project_milestones_inspection_idx on public.project_milestones (verified_inspection_id);
create index project_milestones_verified_by_idx on public.project_milestones (verified_by);

alter table public.milestone_catalog enable row level security;
alter table public.project_milestones enable row level security;
create policy milestone_catalog_read on public.milestone_catalog for select to cde_app
  using (app.current_user_id() is not null);
create policy project_milestones_read on public.project_milestones for select to cde_app
  using (app.can_see_internal(project_id));
grant select on public.milestone_catalog, public.project_milestones to cde_app;

-- El contratista (o Control de Obras) declara que ejecutó un hito.
create function app.report_milestone(p_project_id uuid, p_key text, p_executed_at date)
returns public.project_milestones
language plpgsql security definer set search_path = public, app
as $$
declare
  v_row public.project_milestones;
begin
  if not (app.has_project_role(p_project_id, 'contratista') or app.is_control(p_project_id)) then
    raise exception 'Solo el contratista o Control de Obras registran un hito' using errcode = '42501';
  end if;
  if p_executed_at is null or p_executed_at > current_date then
    raise exception 'La fecha del hito no puede ser futura' using errcode = 'CDE01';
  end if;
  insert into public.project_milestones (project_id, milestone_key, executed_at, reported_by)
  values (p_project_id, p_key, p_executed_at, app.current_user_id())
  returning * into v_row;
  return v_row;
end;
$$;

-- Control de Obras verifica el hito con una inspección realizada del mismo expediente.
create function app.verify_milestone(p_project_id uuid, p_key text, p_inspection_id uuid)
returns public.project_milestones
language plpgsql security definer set search_path = public, app
as $$
declare
  v_row public.project_milestones;
begin
  if not app.is_control(p_project_id) then
    raise exception 'Solo Control de Obras verifica un hito' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.inspections i
    where i.id = p_inspection_id and i.project_id = p_project_id and i.status = 'completed'
  ) then
    raise exception 'La inspección no está realizada o no es de este expediente' using errcode = 'CDE01';
  end if;
  update public.project_milestones
     set verified_at = now(), verified_inspection_id = p_inspection_id, verified_by = app.current_user_id()
   where project_id = p_project_id and milestone_key = p_key and verified_at is null
  returning * into v_row;
  if v_row.id is null then
    raise exception 'El hito no está registrado o ya fue verificado' using errcode = 'CDE04';
  end if;
  return v_row;
end;
$$;

-- El supervisor asignado en Control de Obras es también el responsable del departamento.
create function internal.sync_supervisor_reviewer() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_department uuid;
begin
  if new.status <> 'active' then
    return new;
  end if;
  select id into v_department from public.departments where slug = 'control_obras';
  update public.project_reviewers set status = 'revoked'
   where project_id = new.project_id and department_id = v_department and status = 'active';
  insert into public.project_reviewers (project_id, department_id, reviewer_id, assigned_by)
  values (new.project_id, v_department, new.supervisor_id, new.assigned_by);
  return new;
end;
$$;
create trigger project_supervisor_sync_reviewer after insert on public.project_supervisor_assignments
  for each row execute function internal.sync_supervisor_reviewer();

-- Responsable de seguimiento de una solicitud (Control de Obras o Administración).
create function app.assign_request_follow_up(p_request_id uuid, p_user_id uuid)
returns public.contractor_requests
language plpgsql security definer set search_path = public, app
as $$
declare
  v_row public.contractor_requests;
begin
  select * into v_row from public.contractor_requests where id = p_request_id;
  if v_row.id is null then
    raise exception 'La solicitud no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(v_row.project_id) then
    raise exception 'Solo Control de Obras asigna el seguimiento' using errcode = '42501';
  end if;
  update public.contractor_requests set follow_up_id = p_user_id where id = p_request_id
  returning * into v_row;
  return v_row;
end;
$$;

-- ----------------------------------------------------------------------------------
-- Utilidades internas de los paneles
-- ----------------------------------------------------------------------------------
create function internal.indicator_setting(p_path text[]) returns numeric
language sql stable security definer set search_path = kb
as $$ select (value #>> p_path)::numeric from kb.settings where key = 'indicadores' $$;

-- Visitas por semana que exige una obra de la cartera (frecuencia provisional por vía).
create function internal.weekly_visits(p_track text) returns numeric
language sql stable security definer set search_path = internal
as $$ select coalesce(internal.indicator_setting(array['control_obras', 'visitas_semana_por_obra', p_track]), 1) $$;

-- Cartera de Control de Obras: obras en ejecución.
create function internal.active_works()
returns table (project_id uuid, sector_id text, procedure_track text, supervisor_id uuid)
language sql stable security definer set search_path = public
as $$
  select pr.id, p.sector_id, pr.procedure_track, rv.reviewer_id
  from public.projects pr
  join public.properties p on p.id = pr.property_id
  left join public.project_reviewers rv
    on rv.project_id = pr.id and rv.status = 'active'
   and rv.department_id = (select id from public.departments where slug = 'control_obras')
  where pr.phase = 'obra_activa'
$$;

-- Supervisores de Control de Obras: personas activas con ese rol y su carga semanal.
create function internal.supervisors()
returns table (id uuid, name text, works integer, weekly_load numeric)
language sql stable security definer set search_path = public, internal
as $$
  select pf.id, pf.display_name,
         count(w.project_id)::integer,
         coalesce(sum(internal.weekly_visits(w.procedure_track)), 0)
  from public.profiles pf
  join public.user_roles ur on ur.user_id = pf.id and ur.is_active and ur.role_key = 'control_obras'
  left join internal.active_works() w on w.supervisor_id = pf.id
  where pf.status = 'active'
  group by pf.id, pf.display_name
$$;

create function internal.business_days_in_month(p_until date) returns integer
language sql stable parallel safe
as $$
  select count(*)::integer
  from generate_series(date_trunc('month', p_until)::date, p_until, interval '1 day') d
  where extract(isodow from d) < 6
$$;

-- ----------------------------------------------------------------------------------
-- Alcance de los indicadores de Control de Obras: todo el departamento (null) o un supervisor.
-- ----------------------------------------------------------------------------------
create function internal.works_in_scope(p_supervisor uuid)
returns table (project_id uuid, sector_id text, procedure_track text, supervisor_id uuid)
language sql stable security definer set search_path = internal
as $$
  select w.project_id, w.sector_id, w.procedure_track, w.supervisor_id
  from internal.active_works() w
  where p_supervisor is null or w.supervisor_id = p_supervisor
$$;

-- Expedientes vivos del alcance (para hallazgos y licencias).
create function internal.projects_in_scope(p_supervisor uuid) returns table (project_id uuid)
language sql stable security definer set search_path = public
as $$
  select pr.id from public.projects pr
  where pr.phase <> 'archivo'
    and (p_supervisor is null or exists (
      select 1 from public.project_reviewers rv
      where rv.project_id = pr.id and rv.status = 'active' and rv.reviewer_id = p_supervisor
        and rv.department_id = (select id from public.departments where slug = 'control_obras')))
$$;

-- Conteos de los indicadores en un alcance. Los mismos para el departamento, para cada supervisor
-- del equipo y para el panel propio de un supervisor: una sola definición de cada cifra.
create function internal.control_metrics(p_supervisor uuid) returns jsonb
language sql stable security definer set search_path = public, internal
as $$
  with w as (select * from internal.works_in_scope(p_supervisor)),
  sign as (
    -- Cartel: vale la última inspección que lo comprobó.
    select (select i.site_sign_posted from public.inspections i
             where i.project_id = w.project_id and i.site_sign_posted is not null
             order by i.completed_at desc nulls last limit 1) as posted
    from w
  ),
  h as (
    select h.status, h.due_at, h.created_at, h.resolved_at
    from public.incidents h
    join internal.projects_in_scope(p_supervisor) s on s.project_id = h.project_id
  ),
  m as (select m.verified_at from public.project_milestones m join w on w.project_id = m.project_id),
  req as (
    select cr.created_at from public.contractor_requests cr
    where cr.status in ('submitted', 'in_review')
      and (p_supervisor is null or cr.follow_up_id = p_supervisor)
  )
  select jsonb_build_object(
    'works', (select count(*) from w),
    'inspected', (select count(*) from w where exists (
      select 1 from public.inspections i
      where i.project_id = w.project_id and i.status = 'completed'
        and internal.inspection_department(i.inspection_type) = 'control_obras')),
    'weeklyLoad', (select round(coalesce(sum(internal.weekly_visits(w.procedure_track)), 0), 1) from w),
    'signPosted', (select count(*) from sign where posted),
    'signNotPosted', (select count(*) from sign where not posted),
    'signUnchecked', (select count(*) from sign where posted is null),
    'milestonesExecuted', (select count(*) from m),
    'milestonesVerified', (select count(*) from m where verified_at is not null),
    'findingsOpen', (select count(*) from h where status in ('open', 'in_progress')),
    'findingsOverdue', (select count(*) from h where status in ('open', 'in_progress') and due_at < now()),
    'findingsResolved', (select count(*) from h where status in ('resolved', 'closed')),
    -- I3: hallazgos cerrados en los últimos 90 días (no todo el histórico).
    'findingsCloseDays', (select round(avg(extract(epoch from (resolved_at - created_at)) / 86400), 1)
                            from h where resolved_at >= now() - interval '90 days'),
    'visits', (select count(*) from public.inspections i
                where i.status = 'completed'
                  and internal.inspection_department(i.inspection_type) = 'control_obras'
                  and i.completed_at >= date_trunc('month', now())
                  and (p_supervisor is null or i.inspector_id = p_supervisor)),
    'requestsOpen', (select count(*) from req),
    'requestsOverdue', (select count(*) from req
                         where internal.business_days(req.created_at) > internal.work_limit('solicitud_contratista'))
  )
$$;

-- ----------------------------------------------------------------------------------
-- ICC (índice de cumplimiento del contratista), 0–100 puntos. FÓRMULA PROVISIONAL del CDE
-- hasta que el jefe de Control de Obras confirme la suya; pesos y ventana en kb.settings
-- ('indicadores' → control_obras.icc):
--   * hallazgos corregidos dentro de su plazo (peso 50),
--   * inspecciones sin hallazgo (peso 30),
--   * cartel de obra colocado en sus obras en ejecución (peso 20).
-- Un componente sin datos no cuenta y los pesos se reparten entre los demás. Sin ninguna
-- inspección en la ventana, el contratista no tiene ICC: no se inventa.
-- ----------------------------------------------------------------------------------
create function internal.contractor_icc()
returns table (contractor_id uuid, name text, active_works integer, inspections integer,
               findings_on_time numeric, clean_inspections numeric, sign_posted numeric, icc numeric)
language sql stable security definer set search_path = public, internal
as $$
  with cfg as (
    select coalesce(internal.indicator_setting(array['control_obras', 'icc', 'ventana_dias']), 180)::integer as days,
           coalesce(internal.indicator_setting(array['control_obras', 'icc', 'pesos', 'hallazgos_en_plazo']), 50) as w1,
           coalesce(internal.indicator_setting(array['control_obras', 'icc', 'pesos', 'inspecciones_sin_hallazgo']), 30) as w2,
           coalesce(internal.indicator_setting(array['control_obras', 'icc', 'pesos', 'cartel']), 20) as w3
  ),
  c as (
    select distinct pm.user_id as contractor_id, pm.project_id, pr.phase
    from public.project_members pm
    join public.projects pr on pr.id = pm.project_id
    where pm.membership_role = 'contratista' and pm.status = 'active' and pr.phase <> 'archivo'
  ),
  ins as (
    select c.contractor_id, count(*) as n,
           count(*) filter (where not exists (
             select 1 from public.incidents h where h.inspection_id = i.id)) as clean
    from c
    join public.inspections i on i.project_id = c.project_id
    cross join cfg
    where i.status = 'completed' and internal.inspection_department(i.inspection_type) = 'control_obras'
      and i.completed_at >= now() - make_interval(days => cfg.days)
    group by c.contractor_id
  ),
  fin as (
    -- Solo cuentan los hallazgos ya resueltos o con el plazo cumplido.
    select c.contractor_id,
           count(*) filter (where h.resolved_at is not null or h.due_at < now()) as due,
           count(*) filter (where h.resolved_at is not null and h.resolved_at <= h.due_at) as on_time
    from c
    join public.incidents h on h.project_id = c.project_id
    cross join cfg
    where h.created_at >= now() - make_interval(days => cfg.days)
    group by c.contractor_id
  ),
  sg as (
    select c.contractor_id, count(*) filter (where s.posted) as posted, count(*) as checked
    from c
    cross join lateral (
      select i.site_sign_posted as posted from public.inspections i
      where i.project_id = c.project_id and i.site_sign_posted is not null
      order by i.completed_at desc nulls last limit 1) s
    where c.phase = 'obra_activa'
    group by c.contractor_id
  ),
  parts as (
    select pf.id, pf.display_name,
           (select count(*) from c c2 where c2.contractor_id = pf.id and c2.phase = 'obra_activa')::integer as works,
           coalesce(ins.n, 0)::integer as n,
           round(100.0 * fin.on_time / nullif(fin.due, 0)) as p1,
           round(100.0 * ins.clean / nullif(ins.n, 0)) as p2,
           round(100.0 * sg.posted / nullif(sg.checked, 0)) as p3
    from (select distinct contractor_id from c) cc
    join public.profiles pf on pf.id = cc.contractor_id
    left join ins on ins.contractor_id = pf.id
    left join fin on fin.contractor_id = pf.id
    left join sg on sg.contractor_id = pf.id
  )
  select parts.id, parts.display_name, parts.works, parts.n, parts.p1, parts.p2, parts.p3,
         case when parts.n = 0 then null else round(
           (coalesce(parts.p1 * cfg.w1, 0) + coalesce(parts.p2 * cfg.w2, 0) + coalesce(parts.p3 * cfg.w3, 0))
           / nullif((case when parts.p1 is null then 0 else cfg.w1 end)
                    + (case when parts.p2 is null then 0 else cfg.w2 end)
                    + (case when parts.p3 is null then 0 else cfg.w3 end), 0))
         end
  from parts cross join cfg
$$;

-- ----------------------------------------------------------------------------------
-- Panel de Control de Obras.
--   * Administración General (jefe de todos) y el jefe de Control de Obras: el departamento
--     completo, el equipo de supervisores (team) y el ICC de todos los contratistas.
--   * Cualquier otro supervisor de Control de Obras: el mismo panel limitado a sus obras.
-- ----------------------------------------------------------------------------------
create function app.control_obras_panel() returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_today date := current_date;
  v_month_end date := (date_trunc('month', current_date) + interval '1 month - 1 day')::date;
  v_sup uuid;
  v_head uuid := (select head_id from public.departments where slug = 'control_obras');
  m jsonb;
  v_works integer;
  v_inspected integer;
  v_supervisors integer;
  v_capacity_sup numeric := internal.indicator_setting(array['control_obras', 'visitas_semana_por_supervisor']);
  v_capacity numeric;
  v_demand numeric;
  v_goal_month numeric;
  v_goal_today numeric;
  v_goal_sup numeric;
  v_icc jsonb;
  v_out jsonb;
begin
  if app.is_admin() or app.is_department_head('control_obras') then
    v_sup := null;
  elsif app.has_role('control_obras') then
    v_sup := app.current_user_id();
  else
    raise exception 'Solo Administración General o Control de Obras ven este panel' using errcode = '42501';
  end if;

  m := internal.control_metrics(v_sup);
  v_works := (m ->> 'works')::integer;
  v_inspected := (m ->> 'inspected')::integer;

  -- La meta de visitas sale de la capacidad del equipo; la de cada supervisor es su parte.
  select count(*), coalesce(sum(s.weekly_load), 0) into v_supervisors, v_demand from internal.supervisors() s;
  v_capacity := v_capacity_sup * v_supervisors;
  v_goal_month := round(v_capacity * internal.business_days_in_month(v_month_end) / 5.0);
  v_goal_today := round(v_goal_month * internal.business_days_in_month(v_today)
                        / nullif(internal.business_days_in_month(v_month_end), 0));
  v_goal_sup := round(v_goal_today / nullif(v_supervisors, 0));

  -- ICC de los contratistas con obra en ejecución dentro del alcance.
  select coalesce(jsonb_agg(jsonb_build_object(
           'name', c.name, 'works', c.active_works, 'inspections', c.inspections, 'icc', c.icc,
           'findingsOnTime', c.findings_on_time, 'cleanInspections', c.clean_inspections,
           'signPosted', c.sign_posted) order by c.icc nulls last, c.name), '[]'::jsonb)
    into v_icc
    from internal.contractor_icc() c
   where c.active_works > 0
     and exists (select 1 from public.project_members pm
                   join internal.works_in_scope(v_sup) w on w.project_id = pm.project_id
                  where pm.user_id = c.contractor_id and pm.membership_role = 'contratista'
                    and pm.status = 'active');

  v_out := jsonb_build_object(
    'generatedAt', now(),
    'scope', case when v_sup is null then 'departamento' else 'supervisor' end,
    'supervisorName', (select display_name from public.profiles where id = v_sup),
    'portfolio', jsonb_build_object('activeWorks', v_works, 'trafficLight', null),
    'indicators', jsonb_build_array(
      jsonb_build_object('code', 'I1', 'value', round(100.0 * v_inspected / nullif(v_works, 0))),
      jsonb_build_object('code', 'I2', 'value', round(100.0 * (m ->> 'milestonesVerified')::numeric
                                                       / nullif((m ->> 'milestonesExecuted')::numeric, 0))),
      jsonb_build_object('code', 'I3', 'value', (m ->> 'findingsCloseDays')::numeric),
      jsonb_build_object('code', 'I4', 'value', round(100.0 * (m ->> 'findingsOverdue')::numeric
                                                       / nullif((m ->> 'findingsOpen')::numeric, 0))),
      jsonb_build_object('code', 'I5', 'value', (
        select round(avg((x ->> 'icc')::numeric)) from jsonb_array_elements(v_icc) x)),
      jsonb_build_object('code', 'I6', 'value', round(100.0 * (m ->> 'signPosted')::numeric / nullif(v_works, 0))),
      jsonb_build_object('code', 'I7', 'value', round(100.0 * (m ->> 'visits')::numeric
                                                       / nullif(case when v_sup is null then v_goal_today else v_goal_sup end, 0))),
      jsonb_build_object('code', 'I8', 'value', round(100.0 * (m ->> 'requestsOverdue')::numeric
                                                       / nullif((m ->> 'requestsOpen')::numeric, 0)))
    ),
    'breakdown', jsonb_build_object(
      'coverage', jsonb_build_object('inspected', v_inspected, 'notInspected', v_works - v_inspected),
      'milestones', jsonb_build_object(
        'verified', (m ->> 'milestonesVerified')::integer,
        'unverified', (m ->> 'milestonesExecuted')::integer - (m ->> 'milestonesVerified')::integer),
      'findings', jsonb_build_object(
        'openOnTime', (m ->> 'findingsOpen')::integer - (m ->> 'findingsOverdue')::integer,
        'overdue', (m ->> 'findingsOverdue')::integer,
        'resolved', (m ->> 'findingsResolved')::integer),
      'sign', jsonb_build_object(
        'posted', (m ->> 'signPosted')::integer,
        'notPosted', (m ->> 'signNotPosted')::integer,
        'unchecked', (m ->> 'signUnchecked')::integer)
    ),
    'visits', jsonb_build_object(
      'month', to_char(v_today, 'YYYY-MM'),
      'businessDays', internal.business_days_in_month(v_month_end),
      'businessDaysElapsed', internal.business_days_in_month(v_today),
      'reported', (m ->> 'visits')::integer,
      'goalToDate', case when v_sup is null then v_goal_today else v_goal_sup end,
      'goalMonth', case when v_sup is null then v_goal_month
                        else round(v_goal_month / nullif(v_supervisors, 0)) end,
      'goalPerSupervisor', v_goal_sup,
      -- Visitas por día del mes: para la curva acumulada frente a la meta.
      'daily', coalesce((
        select jsonb_agg(jsonb_build_object('day', t.day, 'visits', t.n) order by t.day)
        from (select i.completed_at::date as day, count(*) as n
                from public.inspections i
               where i.status = 'completed'
                 and internal.inspection_department(i.inspection_type) = 'control_obras'
                 and i.completed_at >= date_trunc('month', now())
                 and (v_sup is null or i.inspector_id = v_sup)
               group by 1) t), '[]'::jsonb),
      'bySupervisor', coalesce((
        select jsonb_agg(jsonb_build_object('name', s.name, 'visits', (
                 select count(*) from public.inspections i
                 where i.inspector_id = s.id and i.status = 'completed'
                   and internal.inspection_department(i.inspection_type) = 'control_obras'
                   and i.completed_at >= date_trunc('month', now()))) order by s.name)
        from internal.supervisors() s where v_sup is null or s.id = v_sup), '[]'::jsonb)
    ),
    'requests', jsonb_build_object(
      'open', (m ->> 'requestsOpen')::integer,
      'overdue', (m ->> 'requestsOverdue')::integer,
      -- Repartir las solicitudes es cosa del jefe: un supervisor solo ve las suyas.
      'unassigned', case when v_sup is null then (
        select count(*) from public.contractor_requests cr
         where cr.status in ('submitted', 'in_review') and cr.follow_up_id is null) else 0 end,
      'oldestDays', (select coalesce(max(current_date - cr.created_at::date), 0)
                       from public.contractor_requests cr
                      where cr.status in ('submitted', 'in_review')
                        and (v_sup is null or cr.follow_up_id = v_sup)),
      'averageDays', (select round(avg(current_date - cr.created_at::date), 1)
                        from public.contractor_requests cr
                       where cr.status in ('submitted', 'in_review')
                         and (v_sup is null or cr.follow_up_id = v_sup)),
      'byFollowUp', case when v_sup is null then coalesce((
        select jsonb_agg(jsonb_build_object('name', t.name, 'open', t.n) order by t.name is null, t.name)
        from (select pf.display_name as name, count(*) as n
                from public.contractor_requests cr
                left join public.profiles pf on pf.id = cr.follow_up_id
               where cr.status in ('submitted', 'in_review')
               group by pf.display_name) t), '[]'::jsonb) else '[]'::jsonb end
    ),
    'capacity', jsonb_build_object(
      'weeklyDemand', case when v_sup is null then round(v_demand, 1) else (m ->> 'weeklyLoad')::numeric end,
      'weeklyCapacity', case when v_sup is null then v_capacity else v_capacity_sup end,
      'loadPct', round(100.0 * case when v_sup is null then v_demand else (m ->> 'weeklyLoad')::numeric end
                       / nullif(case when v_sup is null then v_capacity else v_capacity_sup end, 0)),
      'supervisorsNeeded', case when v_sup is null then ceil(v_demand / nullif(v_capacity_sup, 0)) end,
      'supervisorsAvailable', case when v_sup is null then v_supervisors else 1 end,
      'deficit', case when v_sup is null
                      then greatest(ceil(v_demand / nullif(v_capacity_sup, 0)) - v_supervisors, 0) end,
      'bySupervisor', coalesce((
        select jsonb_agg(jsonb_build_object('name', s.name, 'works', s.works,
                                            'weeklyLoad', round(s.weekly_load, 1)) order by s.name)
        from internal.supervisors() s where v_sup is null or s.id = v_sup), '[]'::jsonb)
    ),
    -- Lo que solo ve el jefe: cada supervisor con sus mismas cifras, para comparar y repartir.
    'team', case when v_sup is null then coalesce((
      select jsonb_agg(internal.control_metrics(s.id) || jsonb_build_object(
               'name', s.name, 'isHead', s.id is not distinct from v_head,
               'visitsGoal', v_goal_sup) order by s.id is not distinct from v_head desc, s.name)
      from internal.supervisors() s), '[]'::jsonb) end,
    'contractors', v_icc,
    'alerts', jsonb_build_array(
      jsonb_build_object('key', 'licencias_vencidas', 'count', (
        select count(*) from public.licenses l
        join internal.projects_in_scope(v_sup) s on s.project_id = l.project_id
        where l.status = 'issued' and l.expires_at < v_today)),
      jsonb_build_object('key', 'licencias_por_vencer', 'count', (
        select count(*) from public.licenses l
        join internal.projects_in_scope(v_sup) s on s.project_id = l.project_id
        where l.status = 'issued' and l.expires_at between v_today and v_today + 60)),
      jsonb_build_object('key', 'obras_sin_inspeccion', 'count', v_works - v_inspected),
      jsonb_build_object('key', 'hitos_sin_verificar', 'count',
        (m ->> 'milestonesExecuted')::integer - (m ->> 'milestonesVerified')::integer),
      jsonb_build_object('key', 'hallazgos_abiertos', 'count', (m ->> 'findingsOpen')::integer),
      jsonb_build_object('key', 'hallazgos_vencidos', 'count', (m ->> 'findingsOverdue')::integer),
      jsonb_build_object('key', 'obras_sin_responsable', 'count', case when v_sup is null then (
        select count(*) from internal.active_works() w where w.supervisor_id is null) end),
      -- Sin definición confirmada: se muestran como «por definir», no se calculan.
      jsonb_build_object('key', 'remodelaciones_sin_clase', 'count', null),
      jsonb_build_object('key', 'posibles_duplicados', 'count', null),
      jsonb_build_object('key', 'hallazgos_sin_levantar', 'count', null),
      jsonb_build_object('key', 'obras_sin_zona_ruteo', 'count', null),
      jsonb_build_object('key', 'contratista_fuera_catalogo', 'count', null)
    )
  );
  -- «Obras sin responsable» es del reparto del jefe: en el panel de un supervisor no aplica.
  if v_sup is not null then
    v_out := jsonb_set(v_out, '{alerts}', (
      select jsonb_agg(a) from jsonb_array_elements(v_out -> 'alerts') a
      where a ->> 'key' <> 'obras_sin_responsable'));
  end if;
  return v_out;
end;
$$;

-- ¿A quién le toca la obra nueva? Regla del panel: si un solo supervisor tiene obras en ese
-- sector, va para él; si no, decide la carga semanal más baja. El CDE propone; repartir el
-- trabajo es del jefe del departamento (o de Administración General).
create function app.suggest_supervisor(p_sector_id text)
returns table (supervisor_id uuid, name text, works_in_sector integer, weekly_load numeric, suggested boolean)
language plpgsql stable security definer set search_path = public, app, internal
as $$
#variable_conflict use_column
begin
  if not (app.is_admin() or app.is_department_head('control_obras')) then
    raise exception 'Solo el jefe de Control de Obras o Administración General reparten las obras'
      using errcode = '42501';
  end if;
  return query
  with s as (
    select sp.id, sp.name, sp.weekly_load,
           (select count(*)::integer from internal.active_works() w
             where w.supervisor_id = sp.id and w.sector_id = p_sector_id) as in_sector
    from internal.supervisors() sp
  ),
  pick as (
    select case
      when (select count(*) from s where in_sector > 0) = 1 then (select id from s where in_sector > 0)
      else (select id from s order by weekly_load, name limit 1)
    end as id
  )
  select s.id, s.name, s.in_sector, round(s.weekly_load, 1), s.id = pick.id
  from s cross join pick
  order by s.name;
end;
$$;

-- ----------------------------------------------------------------------------------
-- Panel de Arquitectura: Administración General y Revisión Técnica. Mide su flujo:
-- lo que entra a revisión, cuánto tarda, cuánto se devuelve y cuántas vueltas da un plano.
-- ----------------------------------------------------------------------------------
create function app.arquitectura_panel() returns jsonb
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
      jsonb_build_object('code', 'A6', 'value', null),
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
