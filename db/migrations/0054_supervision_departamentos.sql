-- =============================================================================
-- 0054 · Supervisión del trabajo de los departamentos (panel de Administración General)
--
-- El CDE de Costasur es de revisión e inspección normativa, no de seguimiento de obra:
-- Arquitectura revisa y aprueba en la fase preliminar; Control de Obras y Mensura inspeccionan
-- el cumplimiento (linderos, retiros, alturas, NPT). Administración General supervisa ese
-- trabajo: qué está pendiente, qué está atrasado y quién lo tiene. Nunca datos de propietarios.
--
-- * project_reviewers: responsable de un expediente en cada departamento.
-- * Plazos en días hábiles (kb.settings 'plazos', provisionales y ajustables).
-- * app.department_workload(): trabajos pendientes con responsable y atraso.
-- * app.department_throughput(días): trabajo hecho y tiempo medio de respuesta.
-- =============================================================================

create table public.project_reviewers (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete restrict,
  department_id uuid not null references public.departments (id) on delete restrict,
  reviewer_id uuid not null references public.profiles (id) on delete restrict,
  status text not null default 'active' check (status in ('active', 'revoked')),
  assigned_by uuid references public.profiles (id) on delete set null,
  assigned_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index project_reviewers_active_key
  on public.project_reviewers (project_id, department_id) where status = 'active';
create index project_reviewers_reviewer_idx on public.project_reviewers (reviewer_id, status);
create index project_reviewers_department_idx on public.project_reviewers (department_id);
create index project_reviewers_assigned_by_idx on public.project_reviewers (assigned_by);

alter table public.project_reviewers enable row level security;
create policy project_reviewers_read on public.project_reviewers for select to cde_app
  using (app.is_admin() or reviewer_id = app.current_user_id() or app.can_see_internal(project_id));
grant select on public.project_reviewers to cde_app;

-- Administración o Gobernanza asignan el responsable; debe tener rol activo en ese departamento.
create function app.assign_project_reviewer(
  p_project_id uuid,
  p_department_slug text,
  p_reviewer_id uuid
) returns public.project_reviewers
language plpgsql security definer set search_path = public, app
as $$
declare
  v_department uuid;
  v_row public.project_reviewers;
begin
  if not app.is_admin() then
    raise exception 'Solo Administración General asigna responsables' using errcode = '42501';
  end if;
  select id into v_department from public.departments where slug = p_department_slug;
  if v_department is null or not exists (select 1 from public.projects where id = p_project_id) then
    raise exception 'El expediente o el departamento no existe' using errcode = 'CDE04';
  end if;
  if not exists (
    select 1 from public.user_roles ur join public.profiles p on p.id = ur.user_id
    where ur.user_id = p_reviewer_id and ur.department_id = v_department and ur.is_active
      and p.status = 'active'
  ) then
    raise exception 'La persona no pertenece a ese departamento' using errcode = 'CDE01';
  end if;
  update public.project_reviewers set status = 'revoked'
   where project_id = p_project_id and department_id = v_department and status = 'active';
  insert into public.project_reviewers (project_id, department_id, reviewer_id, assigned_by)
  values (p_project_id, v_department, p_reviewer_id, app.current_user_id())
  returning * into v_row;
  return v_row;
end;
$$;

-- Días hábiles (lunes a viernes) transcurridos entre dos instantes.
create function internal.business_days(p_from timestamptz, p_to timestamptz default now())
returns integer
language sql stable parallel safe
as $$
  select coalesce(count(*)::integer, 0)
  from generate_series(p_from::date + 1, p_to::date, interval '1 day') d
  where extract(isodow from d) < 6
$$;

create function internal.work_limit(p_kind text) returns integer
language sql stable security definer set search_path = kb
as $$
  select coalesce((select (value ->> p_kind)::integer from kb.settings where key = 'plazos'), 10)
$$;

-- Departamento que dictamina cada categoría documental. Las categorías sin dictamen (reportes,
-- fotografías, informes de inspección, licencias, CAD, otros) devuelven null: un documento
-- compartido de esas categorías no es trabajo pendiente de ningún departamento.
create function internal.review_department(p_category text) returns text
language sql immutable parallel safe
as $$
  select case
    when p_category = 'electrico' then 'electrica'
    when p_category = 'hidrosanitario' then 'hidrosanitaria'
    when p_category = 'paisajismo' then 'paisajismo'
    when p_category = 'legal' then 'legal'
    when p_category = 'levantamiento_limites' then 'mensura'
    when p_category in ('inicio_obra', 'registro_obra', 'cronograma', 'acta_terminacion', 'as_built')
      then 'control_obras'
    when p_category = 'autorizacion'
      or p_category = any (internal.stage_package('anteproyecto'))
      or p_category = any (internal.stage_package('planos_tecnicos')) then 'arquitectura'
    else null
  end
$$;

create function internal.inspection_department(p_type text) returns text
language sql immutable parallel safe
as $$ select case p_type when 'topografica' then 'mensura' when 'seguridad' then 'seguridad' else 'control_obras' end $$;

-- Trabajo pendiente de los departamentos. Sin datos de propietarios: solo el expediente,
-- el activo (código y sector), el trabajo, el departamento y la persona responsable.
create function app.department_workload()
returns table (
  kind text,
  department_slug text,
  department_name text,
  project_id uuid,
  project_code text,
  project_phase text,
  property_code text,
  sector text,
  title text,
  responsible_id uuid,
  responsible_name text,
  since timestamptz,
  business_days integer,
  limit_days integer,
  overdue boolean
)
language plpgsql stable security definer set search_path = public, app, internal
as $$
begin
  if not app.is_admin() then
    raise exception 'Solo Administración General supervisa el trabajo de los departamentos'
      using errcode = '42501';
  end if;
  return query
  with items as (
    -- Documentos sometidos esperando dictamen del departamento.
    select 'revision'::text as kind, internal.review_department(d.category) as dept,
           d.project_id, format('Revisar «%s»', d.title) as title,
           null::uuid as assignee, dv.submitted_at as since, internal.work_limit('revision_documental') as lim,
           internal.business_days(dv.submitted_at) > internal.work_limit('revision_documental') as late
    from public.documents d
    join public.document_versions dv on dv.id = d.current_version_id
    join public.projects pr on pr.id = d.project_id
    where dv.cde_state = 'shared' and pr.phase not in ('archivo', 'cierre')
      and dv.submitted_at is not null
    union all
    -- Inspecciones solicitadas o programadas sin completar.
    select 'inspeccion', internal.inspection_department(i.inspection_type), i.project_id,
           format('Inspección %s', replace(i.inspection_type, '_', ' ')),
           i.inspector_id, coalesce(i.scheduled_at, i.created_at), internal.work_limit('inspeccion'),
           -- Programada: atrasada si pasó la fecha sin hacerse. Solicitada: si pasan 10 días
           -- hábiles sin programarla (Manual 2026 §6).
           coalesce(case when i.status = 'requested' or i.scheduled_at is null
                then internal.business_days(i.created_at) > internal.work_limit('inspeccion')
                else i.scheduled_at < now() - interval '1 day' end, false)
    from public.inspections i
    where i.status in ('requested', 'scheduled', 'in_progress')
    union all
    -- Solicitudes del contratista esperando respuesta de Control de Obras.
    select 'solicitud', 'control_obras', cr.project_id,
           format('Responder solicitud de %s', replace(cr.request_type, '_', ' ')),
           null::uuid, cr.created_at, internal.work_limit('solicitud_contratista'),
           internal.business_days(cr.created_at) > internal.work_limit('solicitud_contratista')
    from public.contractor_requests cr
    where cr.status in ('submitted', 'in_review')
  )
  select i.kind, i.dept, dep.name, i.project_id, pr.project_code, pr.phase,
         prop.property_code, prop.sector, i.title,
         coalesce(i.assignee, rv.reviewer_id), p.display_name, i.since,
         internal.business_days(i.since), i.lim, i.late
  from items i
  join public.projects pr on pr.id = i.project_id
  join public.properties prop on prop.id = pr.property_id
  join public.departments dep on dep.slug = i.dept
  left join public.project_reviewers rv
    on rv.project_id = i.project_id and rv.department_id = dep.id and rv.status = 'active'
  left join public.profiles p on p.id = coalesce(i.assignee, rv.reviewer_id)
  order by i.late desc, internal.business_days(i.since) - i.lim desc, i.since;
end;
$$;

-- Trabajo terminado en los últimos p_days días y tiempo medio de respuesta (días hábiles).
create function app.department_throughput(p_days integer default 30)
returns table (department_slug text, done integer, avg_business_days numeric)
language plpgsql stable security definer set search_path = public, app, internal
as $$
begin
  if not app.is_admin() then
    raise exception 'Solo Administración General supervisa el trabajo de los departamentos'
      using errcode = '42501';
  end if;
  return query
  with done as (
    select dep.slug as dept, internal.business_days(dv.submitted_at, r.created_at) as days
    from public.reviews r
    join public.document_versions dv on dv.id = r.document_version_id
    join public.departments dep on dep.id = r.department_id
    where r.created_at >= now() - make_interval(days => p_days)
      and r.decision in ('aprobado', 'devuelto', 'rechazado') and dv.submitted_at is not null
    union all
    select internal.inspection_department(i.inspection_type),
           internal.business_days(i.created_at, i.completed_at)
    from public.inspections i
    where i.status = 'completed' and i.completed_at >= now() - make_interval(days => p_days)
  )
  select d.dept, count(*)::integer, round(avg(d.days), 1)
  from done d group by d.dept;
end;
$$;
