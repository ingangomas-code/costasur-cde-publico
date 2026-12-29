-- ==================================================================================
-- 0069 - Cierre de obra (R4.1, Manual 2026 §10)
--
-- 1. El contratista (o quien tramita) pide el cierre con la obra terminada: el expediente pasa a
--    «cierre».
-- 2. Se suben el acta de terminación y los planos as built (exteriores y equipos; vía mayor y
--    paneles). Control de Obras registra la inspección de retiro total de escombros y
--    provisionales.
-- 3. Solo bloquea lo incompleto (G2): acta, as built, inspección de escombros, los puntos de
--    Mensura sin verificar o autorizar (R3.2) y una modificación abierta (R3.4).
-- 4. Control de Obras cierra la obra: el expediente pasa a archivo y, si el activo era un solar
--    con obra nueva, su estatus cambia a villa como evento del activo (el mismo acto auditado de
--    siempre); las propuestas de estatus abiertas de ese activo quedan resueltas.
-- La devolución de garantías es financiera y queda fuera del CDE (regla 3).
-- ==================================================================================

create table public.project_closures (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null unique references public.projects (id) on delete cascade,
  requested_by uuid references public.profiles (id) on delete set null,
  requested_at timestamptz not null default now(),
  debris_checked_on date,
  debris_checked_by uuid references public.profiles (id) on delete set null,
  debris_note text check (char_length(debris_note) <= 1000),
  debris_inspection_id uuid references public.inspections (id) on delete set null,
  closed_by uuid references public.profiles (id) on delete set null,
  closed_at timestamptz,
  close_note text check (char_length(close_note) <= 1000),
  status_changed boolean not null default false
);
create index project_closures_requested_by_idx on public.project_closures (requested_by);
create index project_closures_debris_checked_by_idx on public.project_closures (debris_checked_by);
create index project_closures_debris_inspection_idx on public.project_closures (debris_inspection_id);
create index project_closures_closed_by_idx on public.project_closures (closed_by);
alter table public.project_closures enable row level security;
create policy project_closures_read on public.project_closures for select to cde_app
  using (app.can_access_project(project_id));
grant select on public.project_closures to cde_app;

-- Lo que falta para cerrar (G2: solo lo incompleto).
create function internal.closure_missing(p_project_id uuid) returns text[]
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_closure public.project_closures;
  v_missing text[] := '{}';
begin
  select * into v_project from public.projects where id = p_project_id;
  select * into v_closure from public.project_closures where project_id = p_project_id;
  if not exists (select 1 from public.documents d where d.project_id = p_project_id
                  and d.category = 'acta_terminacion' and d.cde_state <> 'archive') then
    v_missing := v_missing || 'Acta de terminación'::text;
  end if;
  if v_project.procedure_track in ('mayor', 'paneles')
     and not exists (select 1 from public.documents d where d.project_id = p_project_id
                      and d.category = 'as_built' and d.cde_state <> 'archive') then
    v_missing := v_missing || 'Planos as built (exteriores y equipos)'::text;
  end if;
  if v_closure.debris_checked_on is null then
    v_missing := v_missing || 'Inspección de retiro de escombros y provisionales'::text;
  end if;
  v_missing := v_missing || internal.survey_missing(p_project_id);
  if (internal.open_modification(p_project_id)).id is not null then
    v_missing := v_missing || 'Hay una modificación abierta'::text;
  end if;
  return v_missing;
end;
$$;

-- El contratista (o quien tramita) pide el cierre: obra terminada.
create function app.request_closure(p_project_id uuid) returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.has_project_role(p_project_id, 'contratista') or app.is_project_submitter(p_project_id)
          or app.is_control(p_project_id)) then
    raise exception 'El cierre lo pide el contratista o quien tramita' using errcode = '42501';
  end if;
  if v_project.phase <> 'obra_activa' then
    raise exception 'El cierre se pide con la obra activa' using errcode = 'CDE01';
  end if;
  if (internal.open_modification(p_project_id)).id is not null then
    raise exception 'Hay una modificación abierta: ciérrela antes de pedir el cierre de obra' using errcode = 'CDE01';
  end if;

  insert into public.project_closures (project_id, requested_by)
  values (p_project_id, app.current_user_id())
  on conflict (project_id) do update set requested_by = excluded.requested_by, requested_at = now();
  update public.projects set phase = 'cierre', operational_status = 'finalizada'
   where id = p_project_id
  returning * into v_project;
  perform internal.record_event(p_project_id, 'closure_requested', 'obra_activa', 'cierre', 'project',
    p_project_id, null, '{}'::jsonb, true);
  perform internal.notify_project(p_project_id, array['control_obras', 'propietario'], 'closure',
    'Cierre de obra solicitado',
    format('%s terminó la obra: falta el acta, los as built y la inspección de escombros.', v_project.project_code));
  return v_project;
end;
$$;

-- Control de Obras: inspección de retiro total de escombros y provisionales.
create function app.record_debris_inspection(p_project_id uuid, p_on date, p_note text)
returns public.project_closures
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.project_closures;
  v_inspection uuid;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(p_project_id) then
    raise exception 'La inspección de escombros la registra Control de Obras' using errcode = '42501';
  end if;
  if app.project_phase(p_project_id) <> 'cierre' then
    raise exception 'La inspección de cierre se registra con el expediente en cierre' using errcode = 'CDE01';
  end if;
  if p_on is null or p_on > current_date then
    raise exception 'Indique la fecha de la inspección (hoy o antes)' using errcode = 'CDE01';
  end if;

  insert into public.inspections (project_id, inspection_type, inspector_id, scheduled_at, completed_at,
                                  status, findings)
  values (p_project_id, 'control_obras', app.current_user_id(), (p_on + time '09:00')::timestamptz,
          (p_on + time '10:00')::timestamptz, 'completed',
          coalesce(nullif(btrim(p_note), ''), 'Retiro total de escombros y provisionales: conforme.'))
  returning id into v_inspection;
  insert into public.project_closures (project_id, requested_by)
  values (p_project_id, app.current_user_id())
  on conflict (project_id) do nothing;
  update public.project_closures
     set debris_checked_on = p_on, debris_checked_by = app.current_user_id(),
         debris_note = nullif(btrim(p_note), ''), debris_inspection_id = v_inspection
   where project_id = p_project_id
  returning * into v_row;
  perform internal.record_event(p_project_id, 'debris_inspected', null, null, 'inspection', v_inspection,
    nullif(btrim(p_note), ''), jsonb_build_object('on', p_on), false);
  return v_row;
end;
$$;

-- Control de Obras cierra la obra: archivo y cambio de estatus del activo.
create function app.close_works(p_project_id uuid, p_note text) returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_missing text[];
  v_to_villa boolean;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(p_project_id) then
    raise exception 'El cierre de obra lo hace Control de Obras' using errcode = '42501';
  end if;
  if v_project.phase <> 'cierre' then
    raise exception 'El expediente no está en cierre' using errcode = 'CDE01';
  end if;
  v_missing := internal.closure_missing(p_project_id);
  if coalesce(array_length(v_missing, 1), 0) > 0 then
    raise exception 'Falta para cerrar la obra: %', array_to_string(v_missing, '; ') using errcode = 'CDE01';
  end if;

  -- Obra nueva sobre un solar: el activo pasa a villa (Manual §10.3), con su evento.
  v_to_villa := v_project.project_type = 'obra_nueva'
    and (select build_status from public.properties where id = v_project.property_id) = 'solar';
  if v_to_villa then
    perform app.set_property_build_status(v_project.property_id, 'villa',
      format('Cierre de obra %s: acta de terminación y as built (Manual §10)', v_project.project_code));
  end if;
  update public.status_proposals
     set status = 'aceptada', decided_by = app.current_user_id(), decided_at = now(),
         decision_note = format('Resuelta con el cierre de obra %s', v_project.project_code)
   where property_id = v_project.property_id and status = 'propuesta'
     and (select build_status from public.properties where id = v_project.property_id) = 'villa';
  insert into public.property_events (property_id, actor_id, event_type, changes, comment)
  values (v_project.property_id, app.current_user_id(), 'works_closed',
          jsonb_build_object('project_code', v_project.project_code, 'project_type', v_project.project_type,
                             'status_changed', v_to_villa),
          nullif(btrim(p_note), ''));

  update public.project_closures
     set closed_by = app.current_user_id(), closed_at = now(), close_note = nullif(btrim(p_note), ''),
         status_changed = v_to_villa
   where project_id = p_project_id;
  update public.projects set phase = 'archivo', operational_status = 'finalizada'
   where id = p_project_id
  returning * into v_project;
  perform internal.record_event(p_project_id, 'works_closed', 'cierre', 'archivo', 'project', p_project_id,
    nullif(btrim(p_note), ''), jsonb_build_object('status_changed', v_to_villa), true);
  perform internal.notify_project(p_project_id, array['propietario', 'contratista', 'arquitecto'], 'closure',
    'Obra cerrada',
    case when v_to_villa
      then format('%s quedó cerrado y la propiedad pasó a estatus villa.', v_project.project_code)
      else format('%s quedó cerrado y archivado.', v_project.project_code) end);
  return v_project;
end;
$$;

-- Estado del cierre para la UI.
create function app.closure_status(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_closure public.project_closures;
begin
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  select * into v_closure from public.project_closures where project_id = p_project_id;
  return jsonb_build_object(
    'phase', v_project.phase,
    'requested_at', v_closure.requested_at,
    'debris_checked_on', v_closure.debris_checked_on,
    'debris_note', v_closure.debris_note,
    'closed_at', v_closure.closed_at,
    'close_note', v_closure.close_note,
    'status_changed', coalesce(v_closure.status_changed, false),
    'needs_as_built', v_project.procedure_track in ('mayor', 'paneles'),
    'will_become_villa', v_project.project_type = 'obra_nueva'
      and (select build_status from public.properties where id = v_project.property_id) = 'solar',
    'missing', case when v_project.phase = 'cierre'
                    then to_jsonb(internal.closure_missing(p_project_id)) else '[]'::jsonb end
  );
end;
$$;

revoke all on function app.request_closure(uuid) from public;
revoke all on function app.record_debris_inspection(uuid, date, text) from public;
revoke all on function app.close_works(uuid, text) from public;
revoke all on function app.closure_status(uuid) from public;
grant execute on function app.request_closure(uuid) to cde_app;
grant execute on function app.record_debris_inspection(uuid, date, text) to cde_app;
grant execute on function app.close_works(uuid, text) to cde_app;
grant execute on function app.closure_status(uuid) to cde_app;
