-- ==================================================================================
-- 0084 - Un expediente abierto por propiedad, «Solicitudes» y Certificado de Terminación
--        (decisiones del autor, 28/11/2026; ADR 0017)
--
-- 1. Una propiedad tiene un solo expediente abierto a la vez, de cualquier tipo. Abierto es
--    todo lo que no está archivado; el cierre de obra cuenta como abierto.
-- 2. Dentro del expediente abierto se pide de todo:
--    * Modificaciones: desde «planos aprobados, esperando inicio» y con la obra activa; también
--      las pide el contratista (y carga sus planos); varias abiertas en paralelo.
--    * Propuestas de cambio del propietario o del contratista: llegan directo a Arquitectura;
--      el arquitecto del expediente las ve, pero no decide.
--    * Solicitudes del expediente: trabajo fuera de horario, equipo pesado en la vía, reunión
--      con Arquitectura o Control de Obras y «otra».
-- 3. Certificado de Terminación de Obra: Control de Obras verifica 11 puntos, firma el
--    inspector y emite el jefe de Control de Obras. Solo entonces se archiva el expediente.
-- 4. Sábados: las obras no trabajan; el equipo de Costasur sí. Para los plazos de los
--    departamentos el sábado cuenta como medio día.
-- ==================================================================================

-- ------------------------------------------------------- 1. Un expediente abierto por propiedad
create or replace function internal.projects_one_new_build()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_code text;
begin
  if new.phase = 'archivo' then
    return new;
  end if;
  select project_code into v_code
    from public.projects
   where property_id = new.property_id and phase <> 'archivo' and id <> new.id
   order by created_at
   limit 1;
  if v_code is not null then
    raise exception 'La propiedad ya tiene el expediente % abierto. Pida cambios, ampliaciones o permisos desde «Solicitudes» de ese expediente.', v_code
      using errcode = 'CDE01';
  end if;
  return new;
end;
$$;

drop trigger projects_one_new_build on public.projects;
create trigger projects_one_new_build before insert or update of project_type, property_id on public.projects
  for each row execute function internal.projects_one_new_build();

-- ------------------------------------------------------- 2. Modificaciones en paralelo
drop index public.project_modifications_open_idx;
create index project_modifications_open_idx on public.project_modifications (project_id, opened_at desc)
  where status = 'abierta';

-- La modificación a la que va una carga: la que indique la sesión (app.modification_id) si está
-- abierta en ese expediente; si no, la más reciente.
create or replace function internal.open_modification(p_project_id uuid)
returns public.project_modifications
language sql stable security definer set search_path = public
as $$
  select m.* from public.project_modifications m
  where m.project_id = p_project_id and m.status = 'abierta'
  order by (m.id::text = coalesce(current_setting('app.modification_id', true), '')) desc,
           m.opened_at desc, m.id desc
  limit 1
$$;

create or replace function internal.modifying(p_project_id uuid)
returns boolean
language sql stable security definer set search_path = public, internal
as $$
  select (select phase from public.projects where id = p_project_id) in ('inicio_obra', 'obra_activa')
     and (internal.open_modification(p_project_id)).id is not null
$$;

-- Cada modificación abierta se cierra sola cuando todo lo que cargó queda aprobado.
create or replace function internal.try_close_modification(p_project_id uuid)
returns void
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_mod public.project_modifications;
begin
  for v_mod in
    select * from public.project_modifications
    where project_id = p_project_id and status = 'abierta'
    order by opened_at
  loop
    if not exists (select 1 from internal.modification_documents(v_mod)) then
      continue;
    end if;
    if exists (select 1 from internal.modification_documents(v_mod) where cde_state <> 'published') then
      continue;
    end if;
    update public.project_modifications
       set status = 'aprobada', decided_by = app.current_user_id(), decided_at = now()
     where id = v_mod.id;
    perform internal.record_event(p_project_id, 'modification_approved', 'abierta', 'aprobada',
      'project_modification', v_mod.id, null, '{}'::jsonb, true);
    perform internal.notify_project(p_project_id, array['propietario', 'arquitecto', 'contratista', 'control_obras'],
      'modification', 'Modificación aprobada',
      'Las nuevas versiones de los planos quedaron aprobadas y son las vigentes en obra.');
  end loop;
end;
$$;

-- Abre una modificación (la usan la petición directa y la propuesta aceptada).
create function internal.start_modification(p_project_id uuid, p_requested_by uuid, p_reason text)
returns public.project_modifications
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_row public.project_modifications;
begin
  select * into v_project from public.projects where id = p_project_id;
  insert into public.project_modifications (project_id, requested_by, reason)
  values (p_project_id, p_requested_by, left(btrim(p_reason), 2000))
  returning * into v_row;
  perform internal.record_event(p_project_id, 'modification_opened', null, 'abierta',
    'project_modification', v_row.id, v_row.reason, '{}'::jsonb, true);
  perform internal.notify_project(p_project_id, array['revisor', 'control_obras', 'contratista', 'arquitecto'],
    'modification', 'Modificación del proyecto',
    format('%s: se abrió una modificación: %s', v_project.project_code, v_row.reason));
  return v_row;
end;
$$;

create or replace function app.open_modification(p_project_id uuid, p_reason text)
returns public.project_modifications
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
  -- [0084] También el contratista: a veces el arquitecto que sometió ya no está.
  if not (app.is_project_submitter(p_project_id) or app.has_project_role(p_project_id, 'propietario')
          or app.is_property_owner(v_project.property_id)
          or app.has_project_role(p_project_id, 'arquitecto')
          or app.has_project_role(p_project_id, 'contratista')) then
    raise exception 'La modificación la pide quien tramita el expediente o su contratista' using errcode = '42501';
  end if;
  if v_project.phase not in ('inicio_obra', 'obra_activa') then
    raise exception 'Las modificaciones se piden con los planos aprobados (desde el inicio de obra). Antes, cargue una nueva versión del plano en la revisión normal.'
      using errcode = 'CDE01';
  end if;
  if v_project.procedure_track = 'registro' then
    raise exception 'Este trámite no tiene planos: para ampliar el alcance, cámbielo a trámite mayor'
      using errcode = 'CDE01';
  end if;
  if nullif(btrim(p_reason), '') is null or char_length(btrim(p_reason)) < 5 then
    raise exception 'Indique el motivo de la modificación' using errcode = 'CDE01';
  end if;
  return internal.start_modification(p_project_id, app.current_user_id(), p_reason);
end;
$$;

-- Estado de las modificaciones: todas las abiertas (en paralelo) y el historial.
create or replace function app.modification_status(p_project_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_open public.project_modifications;
  v_list jsonb;
begin
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  v_open := internal.open_modification(p_project_id);
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id, 'reason', m.reason, 'opened_at', m.opened_at,
           'requested_by_me', m.requested_by = app.current_user_id(),
           'documents', coalesce((select jsonb_agg(to_jsonb(md)) from internal.modification_documents(m) md),
                                 '[]'::jsonb))
           order by m.opened_at desc, m.id desc), '[]'::jsonb)
    into v_list
    from public.project_modifications m
   where m.project_id = p_project_id and m.status = 'abierta';
  return jsonb_build_object(
    'can_modify', v_project.phase in ('inicio_obra', 'obra_activa') and v_project.procedure_track <> 'registro'
                  and (app.is_project_submitter(p_project_id) or app.has_project_role(p_project_id, 'propietario')
                       or app.is_property_owner(v_project.property_id)
                       or app.has_project_role(p_project_id, 'arquitecto')
                       or app.has_project_role(p_project_id, 'contratista')),
    'can_escalate', v_project.project_type = 'mantenimiento'
                    and v_project.phase in ('inicio_obra', 'obra_activa'),
    -- La más reciente (compatibilidad); la lista completa va en open_list.
    'open', case when v_open.id is null then null else jsonb_build_object(
      'id', v_open.id, 'reason', v_open.reason, 'opened_at', v_open.opened_at,
      'requested_by_me', v_open.requested_by = app.current_user_id(),
      'documents', coalesce((select jsonb_agg(to_jsonb(md)) from internal.modification_documents(v_open) md),
                            '[]'::jsonb)) end,
    'open_list', v_list,
    'scope_alert', (select jsonb_build_object('note', a.note, 'flagged_at', a.flagged_at)
                      from public.scope_alerts a where a.project_id = p_project_id and a.resolved_at is null),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'reason', m.reason, 'status', m.status, 'opened_at', m.opened_at,
        'decided_at', m.decided_at, 'decision_note', m.decision_note)
        order by m.opened_at desc, m.id desc)
      from public.project_modifications m
      where m.project_id = p_project_id and m.status <> 'abierta'), '[]'::jsonb)
  );
end;
$$;

-- Cargas: con una modificación abierta, los planos los sube quien tramita o el contratista.
create or replace function app.can_upload_category(p_project_id uuid, p_category text)
returns boolean
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_phase text := app.project_phase(p_project_id);
  v_is_architect boolean := app.has_project_role(p_project_id, 'arquitecto');
  v_is_owner boolean := app.has_project_role(p_project_id, 'propietario');
  v_is_contractor boolean := app.has_project_role(p_project_id, 'contratista');
  v_is_control boolean := app.is_control(p_project_id);
  v_is_reviewer boolean := app.has_project_role(p_project_id, 'revisor');
  -- Tramitador: quien somete los paquetes de anteproyecto y planos técnicos (R1.4).
  v_is_submitter boolean := app.is_project_submitter(p_project_id);
  -- [0067] Modificación abierta: nuevas versiones del juego ejecutivo.
  v_modifying boolean := internal.modifying(p_project_id);
  -- [0084] En una modificación también carga el contratista.
  v_mod_uploader boolean := internal.modifying(p_project_id) and (v_is_submitter or v_is_contractor);
begin
  if app.is_admin() then
    return true;
  end if;
  if v_phase is null then
    return false;
  end if;

  return case
    when p_category = 'autorizacion' then
      (v_is_owner or v_is_architect or exists (
        select 1 from public.project_members pm
        where pm.project_id = p_project_id and pm.user_id = app.current_user_id()
          and pm.membership_role = 'arquitecto' and pm.status = 'pending'
      )) and v_phase = 'autorizacion_inicial'
    when p_category = 'modelo_bim' then
      (v_is_submitter and v_phase in ('anteproyecto', 'planos_tecnicos')) or v_mod_uploader
    when p_category = 'memoria_descriptiva' then
      (v_is_submitter and v_phase in ('anteproyecto', 'planos_tecnicos')) or v_mod_uploader
    when p_category = any (internal.stage_package('anteproyecto')) then
      v_is_submitter and v_phase = 'anteproyecto'
    when p_category = 'paisajismo' then
      (v_is_submitter and v_phase in ('anteproyecto', 'planos_tecnicos')) or v_mod_uploader
    when p_category in ('arquitectonico', 'estructural', 'electrico', 'hidrosanitario', 'climatizacion') then
      (v_is_submitter and v_phase = 'planos_tecnicos') or v_mod_uploader
    when p_category = 'contrato_energia' then
      v_is_submitter and v_phase = 'planos_tecnicos'
    when p_category = 'inicio_obra' then
      v_is_contractor and v_phase = 'inicio_obra'
    when p_category = 'comprobante_tasa' then
      (v_is_contractor or v_is_owner) and v_phase = 'inicio_obra'
    when p_category in ('registro_obra', 'cronograma') then
      (v_is_contractor or v_is_owner or v_is_control) and v_phase in ('inicio_obra', 'obra_activa')
    when p_category in ('fotografia', 'reporte', 'inspeccion') then
      (v_is_contractor or v_is_control) and v_phase = 'obra_activa'
    when p_category = 'levantamiento_limites' then
      (v_is_architect or v_is_submitter or v_is_owner or v_is_contractor or v_is_control or v_is_reviewer)
      and v_phase <> 'archivo'
    when p_category in ('acta_terminacion', 'as_built') then
      (v_is_contractor or v_is_control) and v_phase in ('obra_activa', 'cierre')
    when p_category = 'licencia' then
      v_is_control
    when p_category = 'legal' then
      v_is_reviewer or v_is_control
    when p_category = 'permiso_institucional' then
      (v_is_owner or v_is_submitter) and v_phase in ('planos_tecnicos', 'inicio_obra', 'obra_activa')
    when p_category = 'carta_directorio' then
      false
    when p_category in ('cad', 'otro') then
      (v_is_architect or v_is_contractor or v_is_control or v_is_reviewer)
      and v_phase <> 'autorizacion_inicial'
    else false
  end;
end;
$$;

-- ------------------------------------------------------- 3. Propuestas de cambio
create table public.change_proposals (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  proposed_by uuid references public.profiles (id) on delete set null,
  proposer_role text not null check (proposer_role in ('propietario', 'contratista')),
  description text not null check (char_length(btrim(description)) between 10 and 2000),
  status text not null default 'enviada' check (status in ('enviada', 'aceptada', 'rechazada', 'retirada')),
  created_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  decision_note text check (char_length(decision_note) <= 1000),
  modification_id uuid references public.project_modifications (id) on delete set null
);
create index change_proposals_project_idx on public.change_proposals (project_id, created_at desc, id desc);
create index change_proposals_pending_idx on public.change_proposals (created_at, id) where status = 'enviada';
create index change_proposals_proposed_by_idx on public.change_proposals (proposed_by);
create index change_proposals_decided_by_idx on public.change_proposals (decided_by);
create index change_proposals_modification_idx on public.change_proposals (modification_id);
alter table public.change_proposals enable row level security;
create policy change_proposals_read on public.change_proposals for select to cde_app
  using (app.can_access_project(project_id));
grant select on public.change_proposals to cde_app;

-- Quién es la persona en el expediente (para el menú y las solicitudes).
create function internal.requester_role(p_project_id uuid)
returns text
language sql stable security definer set search_path = public, app
as $$
  select case
    when app.has_project_role(p_project_id, 'propietario')
      or app.is_property_owner((select property_id from public.projects where id = p_project_id)) then 'propietario'
    when app.has_project_role(p_project_id, 'contratista') then 'contratista'
    when app.has_project_role(p_project_id, 'arquitecto') then 'arquitecto'
  end
$$;

-- Arquitectura decide: Revisión Técnica (Arquitectura y Diseño) del expediente, o Administración.
create function internal.is_arquitectura(p_project_id uuid)
returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.is_admin() or (app.has_role('revision_tecnica') and app.has_project_role(p_project_id, 'revisor'))
$$;

create function app.propose_change(p_project_id uuid, p_description text)
returns public.change_proposals
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_role text;
  v_row public.change_proposals;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  v_role := internal.requester_role(p_project_id);
  if v_role not in ('propietario', 'contratista') or v_role is null then
    raise exception 'Proponen cambios el propietario o el contratista del expediente' using errcode = '42501';
  end if;
  if v_project.phase in ('cierre', 'archivo') then
    raise exception 'La obra ya está en cierre: no se proponen cambios' using errcode = 'CDE01';
  end if;
  if char_length(btrim(coalesce(p_description, ''))) < 10 then
    raise exception 'Describa el cambio que propone (al menos 10 caracteres)' using errcode = 'CDE01';
  end if;
  insert into public.change_proposals (project_id, proposed_by, proposer_role, description)
  values (p_project_id, app.current_user_id(), v_role, btrim(p_description))
  returning * into v_row;
  perform internal.record_event(p_project_id, 'change_proposed', null, 'enviada', 'change_proposal', v_row.id,
    v_row.description, jsonb_build_object('proposer_role', v_role), true);
  perform internal.notify_project(p_project_id, array['revisor', 'arquitecto'], 'change_proposal',
    'Propuesta de cambio',
    format('%s: el %s propone un cambio: %s', v_project.project_code, v_role, left(v_row.description, 200)));
  return v_row;
end;
$$;

create function app.decide_change_proposal(p_proposal_id uuid, p_accept boolean, p_note text)
returns public.change_proposals
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.change_proposals;
  v_project public.projects;
  v_mod public.project_modifications;
  v_note text := nullif(btrim(p_note), '');
begin
  select * into v_row from public.change_proposals where id = p_proposal_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La propuesta no existe' using errcode = 'CDE04';
  end if;
  if not internal.is_arquitectura(v_row.project_id) then
    raise exception 'Las propuestas de cambio las decide Arquitectura' using errcode = '42501';
  end if;
  if v_row.status <> 'enviada' then
    raise exception 'La propuesta ya está decidida' using errcode = 'CDE01';
  end if;
  if not p_accept and v_note is null then
    raise exception 'Indique el motivo del rechazo' using errcode = 'CDE01';
  end if;
  select * into v_project from public.projects where id = v_row.project_id;

  if p_accept and v_project.phase in ('inicio_obra', 'obra_activa') and v_project.procedure_track <> 'registro' then
    v_mod := internal.start_modification(v_row.project_id, v_row.proposed_by,
      format('Propuesta aceptada: %s', v_row.description));
  end if;
  update public.change_proposals
     set status = case when p_accept then 'aceptada' else 'rechazada' end,
         decided_by = app.current_user_id(), decided_at = now(), decision_note = v_note,
         modification_id = v_mod.id
   where id = p_proposal_id
  returning * into v_row;
  perform internal.record_event(v_row.project_id,
    case when p_accept then 'change_accepted' else 'change_rejected' end, 'enviada', v_row.status,
    'change_proposal', v_row.id, v_note, jsonb_build_object('modification_id', v_mod.id), true);
  perform internal.notify_project(v_row.project_id, array['propietario', 'contratista', 'arquitecto'],
    'change_proposal',
    case when p_accept then 'Propuesta de cambio aceptada' else 'Propuesta de cambio rechazada' end,
    coalesce(v_note, case
      when v_mod.id is not null then 'Se abrió una modificación: carguen los planos con el cambio.'
      when p_accept and v_project.procedure_track = 'registro' then 'Para ampliar el alcance, cambie el trámite a mayor.'
      when p_accept then 'Carguen una nueva versión del plano en la revisión normal.'
      else 'Arquitectura rechazó la propuesta.' end));
  return v_row;
end;
$$;

create function app.withdraw_change_proposal(p_proposal_id uuid)
returns public.change_proposals
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.change_proposals;
begin
  select * into v_row from public.change_proposals where id = p_proposal_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La propuesta no existe' using errcode = 'CDE04';
  end if;
  if v_row.proposed_by is distinct from app.current_user_id() and not app.is_admin() then
    raise exception 'Solo quien la propuso puede retirarla' using errcode = '42501';
  end if;
  if v_row.status <> 'enviada' then
    raise exception 'La propuesta ya está decidida' using errcode = 'CDE01';
  end if;
  update public.change_proposals
     set status = 'retirada', decided_by = app.current_user_id(), decided_at = now()
   where id = p_proposal_id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'change_withdrawn', 'enviada', 'retirada',
    'change_proposal', v_row.id, null, '{}'::jsonb, true);
  return v_row;
end;
$$;

-- ------------------------------------------------------- 4. Solicitudes del expediente
create table public.project_requests (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  request_type text not null check (request_type in ('fuera_horario', 'equipo_pesado', 'reunion', 'otra')),
  department text not null check (department in ('control_obras', 'arquitectura')),
  requested_by uuid references public.profiles (id) on delete set null,
  requester_role text not null check (requester_role in ('propietario', 'arquitecto', 'contratista')),
  subject text not null check (char_length(btrim(subject)) between 3 and 160),
  details text not null check (char_length(btrim(details)) between 10 and 2000),
  date_from date,
  date_to date,
  time_from time,
  time_to time,
  status text not null default 'enviada' check (status in ('enviada', 'aprobada', 'rechazada', 'cancelada')),
  created_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  decision_note text check (char_length(decision_note) <= 1000),
  scheduled_at timestamptz,
  calendar_activity_id uuid references public.calendar_activities (id) on delete set null,
  check (date_to is null or date_from is null or date_to >= date_from),
  check (request_type not in ('fuera_horario', 'equipo_pesado') or date_from is not null),
  check (request_type <> 'reunion' or status <> 'aprobada' or scheduled_at is not null)
);
create index project_requests_project_idx on public.project_requests (project_id, created_at desc, id desc);
create index project_requests_pending_idx on public.project_requests (department, created_at, id) where status = 'enviada';
create index project_requests_requested_by_idx on public.project_requests (requested_by);
create index project_requests_decided_by_idx on public.project_requests (decided_by);
create index project_requests_activity_idx on public.project_requests (calendar_activity_id);
alter table public.project_requests enable row level security;
create policy project_requests_read on public.project_requests for select to cde_app
  using (app.can_access_project(project_id));
grant select on public.project_requests to cde_app;

-- En qué fases se puede pedir cada solicitud.
create function internal.request_phase_ok(p_type text, p_phase text)
returns boolean
language sql immutable
as $$
  select case
    when p_type in ('fuera_horario', 'equipo_pesado') then p_phase in ('inicio_obra', 'obra_activa', 'cierre')
    else p_phase <> 'archivo'
  end
$$;

create function app.create_project_request(
  p_project_id uuid, p_type text, p_department text, p_subject text, p_details text,
  p_date_from date, p_date_to date, p_time_from time, p_time_to time)
returns public.project_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_role text;
  v_department text;
  v_row public.project_requests;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  v_role := internal.requester_role(p_project_id);
  if v_role is null then
    raise exception 'Las solicitudes las hacen el propietario, el arquitecto o el contratista del expediente'
      using errcode = '42501';
  end if;
  if p_type not in ('fuera_horario', 'equipo_pesado', 'reunion', 'otra') then
    raise exception 'Tipo de solicitud no válido' using errcode = 'CDE01';
  end if;
  if p_type = 'equipo_pesado' and v_role = 'arquitecto' then
    raise exception 'El acceso de equipo pesado lo piden el contratista o el propietario' using errcode = '42501';
  end if;
  if not internal.request_phase_ok(p_type, v_project.phase) then
    raise exception '%', case when p_type in ('fuera_horario', 'equipo_pesado')
      then 'Esta solicitud se hace desde el inicio de obra hasta el cierre'
      else 'El expediente está archivado' end using errcode = 'CDE01';
  end if;
  v_department := case when p_type = 'reunion' then p_department else 'control_obras' end;
  if v_department not in ('control_obras', 'arquitectura') or v_department is null then
    raise exception 'Elija con qué departamento es la reunión' using errcode = 'CDE01';
  end if;
  if p_type in ('fuera_horario', 'equipo_pesado') and p_date_from is null then
    raise exception 'Indique la fecha' using errcode = 'CDE01';
  end if;
  if p_date_from is not null and p_date_from < current_date then
    raise exception 'La fecha no puede ser pasada' using errcode = 'CDE01';
  end if;
  if p_time_from is not null and p_time_to is not null and p_time_to <= p_time_from then
    raise exception 'La hora final debe ser posterior a la inicial' using errcode = 'CDE01';
  end if;

  insert into public.project_requests
    (project_id, request_type, department, requested_by, requester_role, subject, details,
     date_from, date_to, time_from, time_to)
  values (p_project_id, p_type, v_department, app.current_user_id(), v_role, btrim(p_subject), btrim(p_details),
          p_date_from, p_date_to, p_time_from, p_time_to)
  returning * into v_row;
  perform internal.record_event(p_project_id, 'request_submitted', null, 'enviada', 'project_request', v_row.id,
    v_row.subject, jsonb_build_object('request_type', p_type, 'department', v_department), true);
  perform internal.notify_project(p_project_id,
    case when v_department = 'arquitectura' then array['revisor'] else array['control_obras'] end,
    'project_request', 'Nueva solicitud del expediente',
    format('%s: %s', v_project.project_code, v_row.subject));
  return v_row;
end;
$$;

create function app.decide_project_request(
  p_request_id uuid, p_approve boolean, p_note text, p_scheduled_at timestamptz)
returns public.project_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.project_requests;
  v_project public.projects;
  v_note text := nullif(btrim(p_note), '');
  v_activity uuid;
  v_dept uuid;
begin
  select * into v_row from public.project_requests where id = p_request_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La solicitud no existe' using errcode = 'CDE04';
  end if;
  if not (case when v_row.department = 'arquitectura' then internal.is_arquitectura(v_row.project_id)
               else app.is_control(v_row.project_id) end) then
    raise exception 'Esta solicitud la decide %', case when v_row.department = 'arquitectura'
      then 'Arquitectura' else 'Control de Obras' end using errcode = '42501';
  end if;
  if v_row.status <> 'enviada' then
    raise exception 'La solicitud ya está decidida' using errcode = 'CDE01';
  end if;
  if not p_approve and v_note is null then
    raise exception 'Indique el motivo del rechazo' using errcode = 'CDE01';
  end if;
  if p_approve and v_row.request_type = 'reunion' and p_scheduled_at is null then
    raise exception 'Indique la fecha y hora de la reunión' using errcode = 'CDE01';
  end if;
  select * into v_project from public.projects where id = v_row.project_id;

  -- Reunión aceptada: queda en el calendario del expediente con quien la pidió.
  if p_approve and v_row.request_type = 'reunion' then
    select id into v_dept from public.departments where slug = v_row.department;
    insert into public.calendar_activities
      (project_id, department_id, organizer_id, activity_type, title, description, starts_at, ends_at, visibility)
    values (v_row.project_id, v_dept, app.current_user_id(),
            case v_row.requester_role when 'propietario' then 'cita_propietario'
                                      when 'arquitecto' then 'cita_arquitecto' else 'cita_contratista' end,
            left(format('Reunión: %s', v_row.subject), 160), v_row.details,
            p_scheduled_at, p_scheduled_at + interval '1 hour', 'project_members')
    returning id into v_activity;
    insert into public.calendar_activity_participants (activity_id, user_id, participant_role, response_status, added_by)
    values (v_activity, app.current_user_id(), 'organizer', 'accepted', app.current_user_id());
    if v_row.requested_by is not null and v_row.requested_by <> app.current_user_id() then
      insert into public.calendar_activity_participants (activity_id, user_id, participant_role, added_by)
      values (v_activity, v_row.requested_by, 'attendee', app.current_user_id());
    end if;
  end if;

  update public.project_requests
     set status = case when p_approve then 'aprobada' else 'rechazada' end,
         decided_by = app.current_user_id(), decided_at = now(), decision_note = v_note,
         scheduled_at = case when p_approve then p_scheduled_at end,
         calendar_activity_id = v_activity
   where id = p_request_id
  returning * into v_row;
  perform internal.record_event(v_row.project_id,
    case when p_approve then 'request_approved' else 'request_rejected' end, 'enviada', v_row.status,
    'project_request', v_row.id, v_note, jsonb_build_object('request_type', v_row.request_type), true);
  perform internal.notify_project(v_row.project_id, array['propietario', 'contratista', 'arquitecto'],
    'project_request',
    case when p_approve then 'Solicitud aprobada' else 'Solicitud rechazada' end,
    format('%s: %s%s', v_project.project_code, v_row.subject, coalesce(' — ' || v_note, '')));
  return v_row;
end;
$$;

create function app.cancel_project_request(p_request_id uuid)
returns public.project_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.project_requests;
begin
  select * into v_row from public.project_requests where id = p_request_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La solicitud no existe' using errcode = 'CDE04';
  end if;
  if v_row.requested_by is distinct from app.current_user_id() and not app.is_admin() then
    raise exception 'Solo quien la pidió puede cancelarla' using errcode = '42501';
  end if;
  if v_row.status <> 'enviada' then
    raise exception 'La solicitud ya está decidida' using errcode = 'CDE01';
  end if;
  update public.project_requests
     set status = 'cancelada', decided_by = app.current_user_id(), decided_at = now()
   where id = p_request_id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'request_cancelled', 'enviada', 'cancelada',
    'project_request', v_row.id, null, '{}'::jsonb, true);
  return v_row;
end;
$$;

-- El menú «+ Solicitudes» del expediente: qué puede pedir esta persona y por qué no.
create function app.project_solicitudes(p_project_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_role text;
  v_submitter boolean;
  v_menu jsonb := '[]'::jsonb;
  v_obra boolean;
  v_planos boolean;
  v_open boolean;
begin
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  v_role := internal.requester_role(p_project_id);
  v_submitter := app.is_project_submitter(p_project_id);
  v_obra := v_project.phase in ('inicio_obra', 'obra_activa');
  v_planos := v_project.phase in ('anteproyecto', 'planos_tecnicos');
  v_open := v_project.phase not in ('cierre', 'archivo');

  if v_role is not null then
    v_menu := jsonb_build_array(
      jsonb_build_object('key', 'nueva_version', 'group', 'cambios',
        'enabled', v_planos and v_submitter,
        'reason', case when not v_planos then 'Solo antes de la obra (anteproyecto o planos técnicos)'
                       when not v_submitter then 'La carga quien tramita el expediente' end),
      jsonb_build_object('key', 'modificacion', 'group', 'cambios',
        'enabled', v_obra and v_project.procedure_track <> 'registro' and v_role in ('arquitecto', 'contratista', 'propietario')
                   and (v_role <> 'propietario' or v_submitter),
        'reason', case when not v_obra then 'Desde «planos aprobados, esperando inicio» y con la obra activa'
                       when v_project.procedure_track = 'registro' then 'Este trámite no tiene planos: cámbielo a trámite mayor'
                       when v_role = 'propietario' and not v_submitter then 'Proponga el cambio: Arquitectura lo decide' end),
      jsonb_build_object('key', 'propuesta', 'group', 'cambios',
        'enabled', v_open and v_role in ('propietario', 'contratista'),
        'reason', case when not v_open then 'La obra ya está en cierre'
                       when v_role = 'arquitecto' then 'El arquitecto pide la modificación con planos' end),
      jsonb_build_object('key', 'area_anexa', 'group', 'cambios',
        'enabled', v_project.phase <> 'archivo', 'reason', null),
      jsonb_build_object('key', 'reunion', 'group', 'coordinacion',
        'enabled', v_project.phase <> 'archivo', 'reason', null),
      jsonb_build_object('key', 'fuera_horario', 'group', 'permisos',
        'enabled', internal.request_phase_ok('fuera_horario', v_project.phase),
        'reason', case when not internal.request_phase_ok('fuera_horario', v_project.phase)
                       then 'Disponible desde el inicio de obra' end),
      jsonb_build_object('key', 'equipo_pesado', 'group', 'permisos',
        'enabled', internal.request_phase_ok('equipo_pesado', v_project.phase) and v_role <> 'arquitecto',
        'reason', case when not internal.request_phase_ok('equipo_pesado', v_project.phase)
                         then 'Disponible desde el inicio de obra'
                       when v_role = 'arquitecto' then 'Lo piden el contratista o el propietario' end),
      jsonb_build_object('key', 'prorroga', 'group', 'permisos',
        'enabled', v_obra and v_role in ('propietario', 'contratista'),
        'reason', case when not v_obra then 'Con la licencia emitida (inicio u obra activa)'
                       when v_role = 'arquitecto' then 'La piden el contratista o el propietario' end),
      jsonb_build_object('key', 'inspeccion', 'group', 'permisos',
        'enabled', v_project.phase = 'obra_activa' and v_role = 'contratista',
        'reason', case when v_project.phase <> 'obra_activa' then 'Con la obra activa'
                       when v_role <> 'contratista' then 'Las pide el contratista' end),
      jsonb_build_object('key', 'otra', 'group', 'coordinacion',
        'enabled', v_project.phase <> 'archivo', 'reason', null)
    );
  end if;

  return jsonb_build_object(
    'role', v_role,
    'phase', v_project.phase,
    'menu', v_menu,
    'proposals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'proposer_role', c.proposer_role, 'description', c.description, 'status', c.status,
        'created_at', c.created_at, 'decided_at', c.decided_at, 'decision_note', c.decision_note,
        'modification_id', c.modification_id, 'mine', c.proposed_by = app.current_user_id())
        order by c.created_at desc, c.id desc)
      from public.change_proposals c where c.project_id = p_project_id), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'request_type', r.request_type, 'department', r.department,
        'requester_role', r.requester_role, 'subject', r.subject, 'details', r.details,
        'date_from', r.date_from, 'date_to', r.date_to, 'time_from', r.time_from, 'time_to', r.time_to,
        'status', r.status, 'created_at', r.created_at, 'decided_at', r.decided_at,
        'decision_note', r.decision_note, 'scheduled_at', r.scheduled_at,
        'mine', r.requested_by = app.current_user_id(),
        'can_decide', r.status = 'enviada' and case when r.department = 'arquitectura'
          then internal.is_arquitectura(p_project_id) else app.is_control(p_project_id) end)
        order by r.created_at desc, r.id desc)
      from public.project_requests r where r.project_id = p_project_id), '[]'::jsonb),
    'can_decide_proposals', internal.is_arquitectura(p_project_id)
  );
end;
$$;

-- Bandeja de los departamentos: solicitudes y propuestas pendientes que le tocan a quien pregunta.
create function app.solicitudes_inbox()
returns jsonb
language sql stable security definer set search_path = public, app, internal
as $$
  select coalesce(jsonb_agg(x.item order by x.created_at, x.id), '[]'::jsonb)
  from (
    select r.created_at, r.id, jsonb_build_object(
      'kind', 'solicitud', 'id', r.id, 'project_id', r.project_id, 'project_code', pr.project_code,
      'project_title', pr.title, 'request_type', r.request_type, 'department', r.department,
      'requester_role', r.requester_role, 'subject', r.subject, 'details', r.details,
      'date_from', r.date_from, 'date_to', r.date_to, 'time_from', r.time_from, 'time_to', r.time_to,
      'created_at', r.created_at) as item
    from public.project_requests r
    join public.projects pr on pr.id = r.project_id
    where r.status = 'enviada' and app.can_access_project(r.project_id)
      and case when r.department = 'arquitectura' then internal.is_arquitectura(r.project_id)
               else app.is_control(r.project_id) end
    union all
    select c.created_at, c.id, jsonb_build_object(
      'kind', 'propuesta', 'id', c.id, 'project_id', c.project_id, 'project_code', pr.project_code,
      'project_title', pr.title, 'request_type', 'propuesta', 'department', 'arquitectura',
      'requester_role', c.proposer_role, 'subject', 'Propuesta de cambio', 'details', c.description,
      'created_at', c.created_at)
    from public.change_proposals c
    join public.projects pr on pr.id = c.project_id
    where c.status = 'enviada' and app.can_access_project(c.project_id) and internal.is_arquitectura(c.project_id)
  ) x
$$;

-- ------------------------------------------------------- 5. Certificado de Terminación de Obra
create sequence public.closure_certificate_seq;

create table public.closure_verifications (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  round integer not null check (round between 1 and 50),
  status text not null default 'borrador'
    check (status in ('borrador', 'no_conforme', 'firmada_inspector', 'emitido')),
  inspected_on date,
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  general_note text check (char_length(general_note) <= 2000),
  inspector_id uuid references public.profiles (id) on delete set null,
  inspector_signed_at timestamptz,
  head_id uuid references public.profiles (id) on delete set null,
  head_signed_at timestamptz,
  certificate_number text unique,
  certificate_token text unique,
  issued_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, round)
);
create unique index closure_verifications_current_idx on public.closure_verifications (project_id)
  where status in ('borrador', 'firmada_inspector');
create index closure_verifications_inspector_idx on public.closure_verifications (inspector_id);
create index closure_verifications_head_idx on public.closure_verifications (head_id);
create trigger closure_verifications_updated before update on public.closure_verifications
  for each row execute function internal.set_updated_at();
alter table public.closure_verifications enable row level security;
create policy closure_verifications_read on public.closure_verifications for select to cde_app
  using (app.can_access_project(project_id));
grant select on public.closure_verifications to cde_app;

-- Los 11 puntos que verifica Control de Obras (autor, 28/11/2026; se pueden ajustar).
create function internal.closure_checklist()
returns table (key text, sort integer, label text, source text)
language sql immutable
as $$
  values
    ('planos', 1, 'La obra coincide con los planos sellados vigentes y las modificaciones aprobadas', 'Juego sellado y modificaciones'),
    ('as_built', 2, 'As built entregados y coinciden con lo construido', 'Documentos del cierre'),
    ('linderos', 3, 'Linderos y retiros respetados', 'Puntos de control de Mensura'),
    ('alturas', 4, 'Alturas y nivel de piso terminado (NPT)', 'Puntos de control de Mensura y planos'),
    ('areas', 5, 'Áreas construidas conformes a las declaradas', 'Áreas ejecutivas declaradas'),
    ('area_anexa', 6, 'Área anexa formalizada, si la hubo', 'Validación de límites'),
    ('paisajismo', 7, 'Paisajismo, verja y fachada conforme a lo aprobado', 'Dictamen de Paisajismo y planos'),
    ('instalaciones', 8, 'Instalaciones eléctricas e hidrosanitarias conforme a lo aprobado; paneles solares si aplica', 'Dictámenes de las disciplinas'),
    ('escombros', 9, 'Retiro total de escombros y provisionales; vía y áreas comunes en buen estado', 'Inspección de escombros'),
    ('nada_abierto', 10, 'Sin modificaciones ni solicitudes abiertas', 'Modificaciones y solicitudes'),
    ('sanciones', 11, 'Sanciones del expediente resueltas (solo su estado)', 'Sanciones')
$$;

-- Lo que el CDE ya sabe: se precarga y el inspector lo confirma o lo corrige.
create function internal.closure_prefill(p_project_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_closure public.project_closures;
  v_out jsonb := '{}'::jsonb;
  v_survey text[];
begin
  select * into v_project from public.projects where id = p_project_id;
  select * into v_closure from public.project_closures where project_id = p_project_id;

  v_out := v_out || jsonb_build_object('as_built', case
    when v_project.procedure_track not in ('mayor', 'paneles') then jsonb_build_object('result', 'no_aplica', 'note', 'Este trámite no pide as built')
    when exists (select 1 from public.documents d where d.project_id = p_project_id and d.category = 'as_built' and d.cde_state <> 'archive')
      then jsonb_build_object('result', 'conforme', 'note', 'As built cargados en el expediente')
    else jsonb_build_object('result', 'no_conforme', 'note', 'Faltan los as built') end);

  v_survey := internal.survey_missing(p_project_id);
  v_out := v_out || jsonb_build_object('linderos', case
    when coalesce(array_length(v_survey, 1), 0) = 0 then jsonb_build_object('result', 'conforme', 'note', 'Puntos de Mensura verificados o autorizados')
    else jsonb_build_object('result', 'no_conforme', 'note', array_to_string(v_survey, '; ')) end);

  v_out := v_out || jsonb_build_object('area_anexa', case
    when exists (select 1 from public.boundary_validations b where b.project_id = p_project_id and b.annex_decision = 'aprobada' and b.status = 'confirmada')
      then jsonb_build_object('result', 'conforme', 'note', 'Área anexa aprobada y confirmada')
    when exists (select 1 from public.boundary_validations b where b.project_id = p_project_id and b.status not in ('confirmada', 'retirada'))
      then jsonb_build_object('result', 'no_conforme', 'note', 'Validación de límites en curso')
    else jsonb_build_object('result', 'no_aplica', 'note', 'Sin área anexa') end);

  v_out := v_out || jsonb_build_object('escombros', case
    when v_closure.debris_checked_on is not null then jsonb_build_object('result', 'conforme',
      'note', format('Inspección de escombros del %s', to_char(v_closure.debris_checked_on, 'DD/MM/YYYY')))
    else jsonb_build_object('result', 'no_conforme', 'note', 'Falta la inspección de escombros') end);

  v_out := v_out || jsonb_build_object('nada_abierto', case
    when exists (select 1 from public.project_modifications m where m.project_id = p_project_id and m.status = 'abierta')
      then jsonb_build_object('result', 'no_conforme', 'note', 'Hay modificaciones abiertas')
    when exists (select 1 from public.project_requests r where r.project_id = p_project_id and r.status = 'enviada')
      or exists (select 1 from public.change_proposals c where c.project_id = p_project_id and c.status = 'enviada')
      then jsonb_build_object('result', 'no_conforme', 'note', 'Hay solicitudes o propuestas sin decidir')
    else jsonb_build_object('result', 'conforme', 'note', 'Nada abierto') end);

  v_out := v_out || jsonb_build_object('sanciones', case
    when exists (select 1 from public.project_enforcement_actions a where a.project_id = p_project_id and a.status in ('draft', 'issued', 'responded'))
      then jsonb_build_object('result', 'no_conforme', 'note', 'Hay sanciones sin resolver')
    when exists (select 1 from public.project_enforcement_actions a where a.project_id = p_project_id)
      then jsonb_build_object('result', 'conforme', 'note', 'Sanciones resueltas')
    else jsonb_build_object('result', 'no_aplica', 'note', 'Sin sanciones') end);
  return v_out;
end;
$$;

-- Normaliza los puntos que llegan del formulario: solo claves del catálogo, en su orden.
create function internal.closure_items(p_items jsonb)
returns jsonb
language plpgsql immutable
as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_point record;
  v_item jsonb;
  v_result text;
begin
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' then
    raise exception 'Formato de la verificación no válido' using errcode = 'CDE01';
  end if;
  for v_point in select * from internal.closure_checklist() order by sort loop
    select e into v_item from jsonb_array_elements(p_items) e where e ->> 'key' = v_point.key limit 1;
    v_result := v_item ->> 'result';
    if v_result is not null and v_result not in ('conforme', 'no_conforme', 'no_aplica') then
      raise exception 'Resultado no válido en «%»', v_point.label using errcode = 'CDE01';
    end if;
    if char_length(coalesce(v_item ->> 'note', '')) > 1000 then
      raise exception 'La observación de «%» es demasiado larga', v_point.label using errcode = 'CDE01';
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'key', v_point.key, 'result', v_result, 'note', nullif(btrim(coalesce(v_item ->> 'note', '')), '')));
  end loop;
  return v_out;
end;
$$;

create function app.save_closure_verification(p_project_id uuid, p_items jsonb, p_inspected_on date, p_note text)
returns public.closure_verifications
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_row public.closure_verifications;
begin
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(p_project_id) then
    raise exception 'La verificación de cierre la hace Control de Obras' using errcode = '42501';
  end if;
  if v_project.phase <> 'cierre' then
    raise exception 'El expediente no está en cierre' using errcode = 'CDE01';
  end if;
  if p_inspected_on is not null and p_inspected_on > current_date then
    raise exception 'La fecha de la revisión no puede ser futura' using errcode = 'CDE01';
  end if;
  select * into v_row from public.closure_verifications
   where project_id = p_project_id and status in ('borrador', 'firmada_inspector') for update;
  if v_row.status = 'firmada_inspector' then
    raise exception 'La verificación ya está firmada: falta la firma del jefe de Control de Obras' using errcode = 'CDE01';
  end if;
  if v_row.id is null then
    insert into public.closure_verifications (project_id, round, inspected_on, items, general_note)
    values (p_project_id,
            coalesce((select max(round) from public.closure_verifications where project_id = p_project_id), 0) + 1,
            p_inspected_on, internal.closure_items(p_items), nullif(btrim(p_note), ''))
    returning * into v_row;
  else
    update public.closure_verifications
       set inspected_on = p_inspected_on, items = internal.closure_items(p_items),
           general_note = nullif(btrim(p_note), '')
     where id = v_row.id
    returning * into v_row;
  end if;
  return v_row;
end;
$$;

-- El inspector firma: todo conforme → al jefe; algo no conforme → lista de pendientes.
create function app.sign_closure_verification(p_project_id uuid)
returns public.closure_verifications
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_row public.closure_verifications;
  v_pending text;
  v_missing text[];
begin
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(p_project_id) then
    raise exception 'La verificación de cierre la firma Control de Obras' using errcode = '42501';
  end if;
  if v_project.phase <> 'cierre' then
    raise exception 'El expediente no está en cierre' using errcode = 'CDE01';
  end if;
  select * into v_row from public.closure_verifications
   where project_id = p_project_id and status = 'borrador' for update;
  if v_row.id is null then
    raise exception 'Guarde primero la verificación' using errcode = 'CDE01';
  end if;
  if v_row.inspected_on is null then
    raise exception 'Indique la fecha de la revisión' using errcode = 'CDE01';
  end if;
  if exists (select 1 from jsonb_array_elements(v_row.items) e where e ->> 'result' is null) then
    raise exception 'Responda los 11 puntos antes de firmar' using errcode = 'CDE01';
  end if;
  select string_agg(format('%s%s', c.label, coalesce(': ' || (e ->> 'note'), '')), '; ' order by c.sort)
    into v_pending
    from jsonb_array_elements(v_row.items) e
    join internal.closure_checklist() c on c.key = e ->> 'key'
   where e ->> 'result' = 'no_conforme';

  if v_pending is null then
    v_missing := internal.closure_missing(p_project_id);
    if coalesce(array_length(v_missing, 1), 0) > 0 then
      raise exception 'Falta para cerrar la obra: %', array_to_string(v_missing, '; ') using errcode = 'CDE01';
    end if;
  end if;

  update public.closure_verifications
     set status = case when v_pending is null then 'firmada_inspector' else 'no_conforme' end,
         inspector_id = app.current_user_id(), inspector_signed_at = now()
   where id = v_row.id
  returning * into v_row;
  if v_pending is null then
    perform internal.record_event(p_project_id, 'closure_verified', 'cierre', 'cierre', 'closure_verification', v_row.id,
      v_row.general_note, jsonb_build_object('round', v_row.round), true);
    perform internal.notify_project(p_project_id, array['control_obras'], 'closure',
      'Verificación de cierre firmada',
      format('%s: el inspector firmó la verificación. Falta la firma del jefe de Control de Obras para emitir el certificado.', v_project.project_code));
  else
    perform internal.record_event(p_project_id, 'closure_not_conforming', 'cierre', 'cierre', 'closure_verification', v_row.id,
      v_pending, jsonb_build_object('round', v_row.round), true);
    perform internal.notify_project(p_project_id, array['propietario', 'contratista', 'arquitecto'], 'closure',
      'Cierre de obra: hay pendientes',
      format('%s: Control de Obras encontró pendientes: %s', v_project.project_code, v_pending));
  end if;
  return v_row;
end;
$$;

-- El jefe de Control de Obras firma y emite el certificado; el expediente se archiva.
create function app.issue_closure_certificate(p_project_id uuid, p_note text)
returns public.closure_verifications
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_row public.closure_verifications;
begin
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.is_admin() or (app.is_department_head('control_obras') and app.is_control(p_project_id))) then
    raise exception 'El certificado lo emite el jefe de Control de Obras' using errcode = '42501';
  end if;
  select * into v_row from public.closure_verifications
   where project_id = p_project_id and status = 'firmada_inspector' for update;
  if v_row.id is null then
    raise exception 'Falta la verificación firmada por el inspector' using errcode = 'CDE01';
  end if;
  update public.closure_verifications
     set status = 'emitido', head_id = app.current_user_id(), head_signed_at = now(), issued_at = now(),
         certificate_number = format('CT-%s-%s', to_char(now() at time zone 'America/Santo_Domingo', 'YYYY'),
                                     lpad(nextval('public.closure_certificate_seq')::text, 4, '0')),
         certificate_token = replace(gen_random_uuid()::text, '-', '')
   where id = v_row.id
  returning * into v_row;
  perform internal.record_event(p_project_id, 'closure_certificate_issued', 'cierre', 'cierre',
    'closure_verification', v_row.id, nullif(btrim(p_note), ''),
    jsonb_build_object('certificate_number', v_row.certificate_number), true);
  perform app.close_works(p_project_id,
    coalesce(nullif(btrim(p_note), ''), format('Certificado de Terminación de Obra %s', v_row.certificate_number)));
  return v_row;
end;
$$;

-- El cierre solo lo hace la emisión del certificado (las demás reglas de 0069 siguen).
create or replace function app.close_works(p_project_id uuid, p_note text)
returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_missing text[];
  v_to_villa boolean;
  v_certificate text;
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
  -- [0084] Sin certificado emitido no se archiva.
  select certificate_number into v_certificate from public.closure_verifications
   where project_id = p_project_id and status = 'emitido';
  if v_certificate is null then
    raise exception 'La obra se cierra al emitir el Certificado de Terminación de Obra' using errcode = 'CDE01';
  end if;
  v_missing := internal.closure_missing(p_project_id);
  if coalesce(array_length(v_missing, 1), 0) > 0 then
    raise exception 'Falta para cerrar la obra: %', array_to_string(v_missing, '; ') using errcode = 'CDE01';
  end if;

  v_to_villa := v_project.project_type = 'obra_nueva'
    and (select build_status from public.properties where id = v_project.property_id) = 'solar';
  if v_to_villa then
    perform app.set_property_build_status(v_project.property_id, 'villa',
      format('Cierre de obra %s: Certificado de Terminación %s (Manual §10)', v_project.project_code, v_certificate));
  end if;
  update public.status_proposals
     set status = 'aceptada', decided_by = app.current_user_id(), decided_at = now(),
         decision_note = format('Resuelta con el cierre de obra %s', v_project.project_code)
   where property_id = v_project.property_id and status = 'propuesta'
     and (select build_status from public.properties where id = v_project.property_id) = 'villa';
  insert into public.property_events (property_id, actor_id, event_type, changes, comment)
  values (v_project.property_id, app.current_user_id(), 'works_closed',
          jsonb_build_object('project_code', v_project.project_code, 'project_type', v_project.project_type,
                             'status_changed', v_to_villa, 'certificate_number', v_certificate),
          nullif(btrim(p_note), ''));

  update public.project_closures
     set closed_by = app.current_user_id(), closed_at = now(), close_note = nullif(btrim(p_note), ''),
         status_changed = v_to_villa
   where project_id = p_project_id;
  update public.projects set phase = 'archivo', operational_status = 'finalizada'
   where id = p_project_id
  returning * into v_project;
  perform internal.record_event(p_project_id, 'works_closed', 'cierre', 'archivo', 'project', p_project_id,
    nullif(btrim(p_note), ''), jsonb_build_object('status_changed', v_to_villa, 'certificate_number', v_certificate), true);
  perform internal.notify_project(p_project_id, array['propietario', 'contratista', 'arquitecto'], 'closure',
    'Obra cerrada',
    case when v_to_villa
      then format('%s: Certificado de Terminación %s emitido; la propiedad pasó a estatus villa.', v_project.project_code, v_certificate)
      else format('%s: Certificado de Terminación %s emitido; el expediente quedó archivado.', v_project.project_code, v_certificate) end);
  return v_project;
end;
$$;

-- Estado del cierre con la verificación y el certificado.
create or replace function app.closure_status(p_project_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_closure public.project_closures;
  v_current public.closure_verifications;
  v_issued public.closure_verifications;
  v_prefill jsonb;
begin
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  select * into v_closure from public.project_closures where project_id = p_project_id;
  select * into v_current from public.closure_verifications
   where project_id = p_project_id order by round desc limit 1;
  select * into v_issued from public.closure_verifications
   where project_id = p_project_id and status = 'emitido';
  v_prefill := case when v_project.phase = 'cierre' then internal.closure_prefill(p_project_id) else '{}'::jsonb end;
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
                    then to_jsonb(internal.closure_missing(p_project_id)) else '[]'::jsonb end,
    -- [0084] Verificación y certificado.
    'checklist', (
      select jsonb_agg(jsonb_build_object(
        'key', c.key, 'label', c.label, 'source', c.source,
        'result', coalesce(e ->> 'result', v_prefill -> c.key ->> 'result'),
        'note', coalesce(e ->> 'note', v_prefill -> c.key ->> 'note'),
        'prefilled', e ->> 'result' is null and v_prefill ? c.key)
        order by c.sort)
      from internal.closure_checklist() c
      left join lateral (
        select x from jsonb_array_elements(case when v_current.status = 'borrador' or v_current.status = 'firmada_inspector'
                                                 or v_current.status = 'emitido' then v_current.items else '[]'::jsonb end) x
        where x ->> 'key' = c.key limit 1) l(e) on true),
    'verification', case when v_current.id is null then null else jsonb_build_object(
      'id', v_current.id, 'round', v_current.round, 'status', v_current.status,
      'inspected_on', v_current.inspected_on, 'general_note', v_current.general_note,
      'inspector_name', (select display_name from public.profiles where id = v_current.inspector_id),
      'inspector_signed_at', v_current.inspector_signed_at,
      'head_name', (select display_name from public.profiles where id = v_current.head_id),
      'head_signed_at', v_current.head_signed_at) end,
    'rounds', coalesce((
      select jsonb_agg(jsonb_build_object('round', v.round, 'status', v.status, 'inspected_on', v.inspected_on,
        'pending', (select jsonb_agg(c.label order by c.sort) from jsonb_array_elements(v.items) e
                     join internal.closure_checklist() c on c.key = e ->> 'key' where e ->> 'result' = 'no_conforme'))
        order by v.round)
      from public.closure_verifications v where v.project_id = p_project_id and v.status = 'no_conforme'), '[]'::jsonb),
    'certificate', case when v_issued.id is null then null else jsonb_build_object(
      'number', v_issued.certificate_number, 'issued_at', v_issued.issued_at, 'token', v_issued.certificate_token,
      'inspector_name', (select display_name from public.profiles where id = v_issued.inspector_id),
      'head_name', (select display_name from public.profiles where id = v_issued.head_id)) end,
    'can_verify', v_project.phase = 'cierre' and app.is_control(p_project_id),
    'can_issue', v_project.phase = 'cierre' and v_current.status = 'firmada_inspector'
                 and (app.is_admin() or (app.is_department_head('control_obras') and app.is_control(p_project_id)))
  );
end;
$$;

-- Datos del certificado (PDF y verificación pública por QR): solo la propiedad, sin propietario.
create function internal.closure_certificate_data(p_verification public.closure_verifications)
returns jsonb
language sql stable security definer set search_path = public, internal
as $$
  select jsonb_build_object(
    'number', p_verification.certificate_number,
    'issued_at', p_verification.issued_at,
    'token', p_verification.certificate_token,
    'inspected_on', p_verification.inspected_on,
    'project_code', pr.project_code,
    'project_title', pr.title,
    'project_type', pr.project_type,
    'property_code', p.property_code,
    'property_name', p.name,
    'sector', p.sector,
    'license_number', (select l.license_number from public.licenses l where l.project_id = pr.id
                       order by l.issued_at desc nulls last limit 1),
    'architect_name', (select string_agg(pf.display_name, ', ' order by pf.display_name)
                       from public.project_members pm join public.profiles pf on pf.id = pm.user_id
                       where pm.project_id = pr.id and pm.membership_role = 'arquitecto' and pm.status = 'active'),
    'contractor_name', (select string_agg(pf.display_name, ', ' order by pf.display_name)
                        from public.project_members pm join public.profiles pf on pf.id = pm.user_id
                        where pm.project_id = pr.id and pm.membership_role = 'contratista' and pm.status = 'active'),
    'inspector_name', (select display_name from public.profiles where id = p_verification.inspector_id),
    'inspector_signed_at', p_verification.inspector_signed_at,
    'head_name', (select display_name from public.profiles where id = p_verification.head_id),
    'head_signed_at', p_verification.head_signed_at,
    'items', (select jsonb_agg(jsonb_build_object('label', c.label, 'result', e ->> 'result', 'note', e ->> 'note')
                               order by c.sort)
              from jsonb_array_elements(p_verification.items) e
              join internal.closure_checklist() c on c.key = e ->> 'key')
  )
  from public.projects pr
  join public.properties p on p.id = pr.property_id
  where pr.id = p_verification.project_id
$$;

create function app.closure_certificate(p_project_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_row public.closure_verifications;
begin
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  select * into v_row from public.closure_verifications where project_id = p_project_id and status = 'emitido';
  if v_row.id is null then
    raise exception 'El certificado no está emitido' using errcode = 'CDE04';
  end if;
  return internal.closure_certificate_data(v_row);
end;
$$;

-- Verificación pública del QR del certificado (sin sesión, sin datos personales del propietario).
create function app.verify_closure_certificate(p_token text)
returns jsonb
language sql stable security definer set search_path = public, internal
as $$
  select internal.closure_certificate_data(v) - 'token' - 'items'
  from public.closure_verifications v
  where v.certificate_token = p_token and v.status = 'emitido'
$$;

-- ------------------------------------------------------- 6. Sábados de oficina (medio día)
-- Días de oficina transcurridos: lunes a viernes cuentan 1; el sábado, 0,5 (Costasur trabaja
-- medio día); el domingo, 0. Las obras siguen sin sábados (calendario de obra, I2).
create function internal.office_days(p_from timestamptz, p_to timestamptz default now())
returns numeric
language sql stable parallel safe
as $$
  select coalesce(sum(case when extract(isodow from d) < 6 then 1
                           when extract(isodow from d) = 6 then 0.5 else 0 end), 0)
  from generate_series(p_from::date + 1, p_to::date, interval '1 day') d
$$;

-- Los plazos de los departamentos (bandejas, indicadores, Mensura) cuentan en días de oficina,
-- redondeados hacia abajo: dos sábados suman un día.
create or replace function internal.business_days(p_from timestamptz, p_to timestamptz default now())
returns integer
language sql stable parallel safe
as $$
  select floor(internal.office_days(p_from, p_to))::integer
$$;

revoke all on function app.propose_change(uuid, text) from public;
revoke all on function app.decide_change_proposal(uuid, boolean, text) from public;
revoke all on function app.withdraw_change_proposal(uuid) from public;
revoke all on function app.create_project_request(uuid, text, text, text, text, date, date, time, time) from public;
revoke all on function app.decide_project_request(uuid, boolean, text, timestamptz) from public;
revoke all on function app.cancel_project_request(uuid) from public;
revoke all on function app.project_solicitudes(uuid) from public;
revoke all on function app.solicitudes_inbox() from public;
revoke all on function app.save_closure_verification(uuid, jsonb, date, text) from public;
revoke all on function app.sign_closure_verification(uuid) from public;
revoke all on function app.issue_closure_certificate(uuid, text) from public;
revoke all on function app.closure_certificate(uuid) from public;
revoke all on function app.verify_closure_certificate(text) from public;
grant execute on function app.propose_change(uuid, text) to cde_app;
grant execute on function app.decide_change_proposal(uuid, boolean, text) to cde_app;
grant execute on function app.withdraw_change_proposal(uuid) to cde_app;
grant execute on function app.create_project_request(uuid, text, text, text, text, date, date, time, time) to cde_app;
grant execute on function app.decide_project_request(uuid, boolean, text, timestamptz) to cde_app;
grant execute on function app.cancel_project_request(uuid) to cde_app;
grant execute on function app.project_solicitudes(uuid) to cde_app;
grant execute on function app.solicitudes_inbox() to cde_app;
grant execute on function app.save_closure_verification(uuid, jsonb, date, text) to cde_app;
grant execute on function app.sign_closure_verification(uuid) to cde_app;
grant execute on function app.issue_closure_certificate(uuid, text) to cde_app;
grant execute on function app.closure_certificate(uuid) to cde_app;
grant execute on function app.verify_closure_certificate(text) to cde_app;
