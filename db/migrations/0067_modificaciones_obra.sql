-- ==================================================================================
-- 0067 - Modificaciones con obra iniciada y cambio de mantenimiento a trámite mayor (R3.4)
--
-- * Modificación: con la obra activa, quien tramita pide una modificación (un botón y un
--   motivo). Mientras está abierta puede cargar nuevas versiones de los planos técnicos, que
--   Arquitectura y las disciplinas revisan en la etapa «modificacion». La obra NO se detiene.
--   La modificación se cierra sola cuando todas las versiones nuevas quedan aprobadas;
--   Arquitectura puede rechazarla con motivo y quien la pidió puede retirarla si no cargó nada.
-- * En obra sigue valiendo la última versión APROBADA: la verificación del QR ya no da por
--   sustituido un plano mientras su nueva versión está en revisión.
-- * Mantenimiento → mayor: antes de ampliar el alcance, el trámite de mantenimiento pasa a
--   remodelación, anexo u obra nueva y vuelve a anteproyecto (Comité, Directorio, planos y un
--   nuevo Registro de Obra). La licencia de mantenimiento sigue para su alcance.
-- ==================================================================================

alter table public.reviews drop constraint reviews_workflow_stage_check;
alter table public.reviews add constraint reviews_workflow_stage_check check (workflow_stage in (
  'autorizacion', 'anteproyecto', 'planos_tecnicos', 'legal', 'inicio_obra', 'modificacion'
));

create table public.project_modifications (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  requested_by uuid references public.profiles (id) on delete set null,
  reason text not null check (char_length(btrim(reason)) between 5 and 2000),
  status text not null default 'abierta' check (status in ('abierta', 'aprobada', 'rechazada', 'retirada')),
  opened_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  decision_note text check (char_length(decision_note) <= 1000)
);
create unique index project_modifications_open_idx on public.project_modifications (project_id)
  where status = 'abierta';
create index project_modifications_project_idx on public.project_modifications (project_id, opened_at desc, id desc);
create index project_modifications_requested_by_idx on public.project_modifications (requested_by);
create index project_modifications_decided_by_idx on public.project_modifications (decided_by);
alter table public.project_modifications enable row level security;
create policy project_modifications_read on public.project_modifications for select to cde_app
  using (app.can_access_project(project_id));
grant select on public.project_modifications to cde_app;

create function internal.open_modification(p_project_id uuid) returns public.project_modifications
language sql stable security definer set search_path = public
as $$
  select m.* from public.project_modifications m
  where m.project_id = p_project_id and m.status = 'abierta'
$$;

create function internal.modifying(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, internal
as $$
  select (select phase from public.projects where id = p_project_id) = 'obra_activa'
     and (internal.open_modification(p_project_id)).id is not null
$$;

-- Cada versión cargada durante una modificación queda vinculada a ella (lo cargado en ESA
-- modificación, sin depender de la hora).
alter table public.document_versions
  add column modification_id uuid references public.project_modifications (id) on delete set null;
create index document_versions_modification_idx on public.document_versions (modification_id);

create function internal.link_version_to_modification() returns trigger
language plpgsql security definer set search_path = public, internal
as $$
declare
  v_project uuid;
  v_category text;
begin
  select d.project_id, d.category into v_project, v_category from public.documents d where d.id = new.document_id;
  if v_category = any (internal.stage_package('planos_tecnicos')) and internal.modifying(v_project) then
    new.modification_id := (internal.open_modification(v_project)).id;
  end if;
  return new;
end;
$$;
create trigger document_versions_modification before insert on public.document_versions
  for each row execute function internal.link_version_to_modification();

-- Planos cuya versión vigente se cargó en la modificación.
create function internal.modification_documents(p_modification public.project_modifications)
returns table (document_id uuid, title text, category text, version_number integer, cde_state text)
language sql stable security definer set search_path = public, internal
as $$
  select d.id, d.title, d.category, v.version_number, v.cde_state
  from public.documents d
  join public.document_versions v on v.id = d.current_version_id
  where d.project_id = p_modification.project_id
    and d.cde_state <> 'archive'
    and v.modification_id = p_modification.id
  order by d.title, d.id
$$;

-- El alcance «técnicos» de la autorización cubre también las modificaciones de la obra
-- (copia de 0057 con ese caso).
create or replace function internal.authorization_covers(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, app, internal
as $$
  select coalesce((
    select a.scope = 'todo'
        or (a.scope = 'anteproyecto' and pr.phase = 'anteproyecto')
        or (a.scope = 'tecnicos' and pr.phase = 'planos_tecnicos')
        or (a.scope = 'tecnicos' and internal.modifying(p_project_id))
        or (a.scope = 'registro' and pr.phase in ('inicio_obra', 'obra_activa'))
    from public.project_authorizations a
    join public.projects pr on pr.id = a.project_id
    where a.project_id = p_project_id and a.status = 'vigente'
  ), true)
$$;

-- Cierra la modificación cuando todo lo cargado está aprobado (publicado).
create function internal.try_close_modification(p_project_id uuid) returns void
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_mod public.project_modifications := internal.open_modification(p_project_id);
begin
  if v_mod.id is null then
    return;
  end if;
  if not exists (select 1 from internal.modification_documents(v_mod)) then
    return;
  end if;
  if exists (select 1 from internal.modification_documents(v_mod) where cde_state <> 'published') then
    return;
  end if;
  update public.project_modifications
     set status = 'aprobada', decided_by = app.current_user_id(), decided_at = now()
   where id = v_mod.id;
  perform internal.record_event(p_project_id, 'modification_approved', 'abierta', 'aprobada',
    'project_modification', v_mod.id, null, '{}'::jsonb, true);
  perform internal.notify_project(p_project_id, array['propietario', 'arquitecto', 'contratista', 'control_obras'],
    'modification', 'Modificación aprobada',
    'Las nuevas versiones de los planos quedaron aprobadas y son las vigentes en obra.');
end;
$$;

-- Pedir una modificación: un botón y un motivo.
create function app.open_modification(p_project_id uuid, p_reason text)
returns public.project_modifications
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_row public.project_modifications;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.is_project_submitter(p_project_id) or app.has_project_role(p_project_id, 'propietario')
          or app.is_property_owner(v_project.property_id)) then
    raise exception 'La modificación la pide quien tramita el expediente' using errcode = '42501';
  end if;
  if v_project.phase <> 'obra_activa' then
    raise exception 'Las modificaciones se piden con la obra activa' using errcode = 'CDE01';
  end if;
  if v_project.procedure_track = 'registro' then
    raise exception 'Este trámite no tiene planos: para ampliar el alcance, cámbielo a trámite mayor'
      using errcode = 'CDE01';
  end if;
  if internal.modifying(p_project_id) then
    raise exception 'Ya hay una modificación abierta' using errcode = 'CDE01';
  end if;
  if nullif(btrim(p_reason), '') is null or char_length(btrim(p_reason)) < 5 then
    raise exception 'Indique el motivo de la modificación' using errcode = 'CDE01';
  end if;

  insert into public.project_modifications (project_id, requested_by, reason)
  values (p_project_id, app.current_user_id(), btrim(p_reason))
  returning * into v_row;
  perform internal.record_event(p_project_id, 'modification_opened', null, 'abierta',
    'project_modification', v_row.id, btrim(p_reason), '{}'::jsonb, true);
  perform internal.notify_project(p_project_id, array['revisor', 'control_obras'], 'modification',
    'Modificación con obra iniciada',
    format('%s pidió una modificación: %s', v_project.project_code, btrim(p_reason)));
  return v_row;
end;
$$;

-- Quien la pidió (o el propietario) la retira si todavía no cargó ninguna versión.
create function app.withdraw_modification(p_modification_id uuid) returns public.project_modifications
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.project_modifications;
begin
  select * into v_row from public.project_modifications where id = p_modification_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La modificación no existe' using errcode = 'CDE04';
  end if;
  if not (v_row.requested_by = app.current_user_id() or app.has_project_role(v_row.project_id, 'propietario')
          or app.is_admin()) then
    raise exception 'Solo quien pidió la modificación puede retirarla' using errcode = '42501';
  end if;
  if v_row.status <> 'abierta' then
    raise exception 'La modificación ya está cerrada' using errcode = 'CDE01';
  end if;
  if exists (select 1 from internal.modification_documents(v_row)) then
    raise exception 'Ya hay planos cargados: Arquitectura debe revisarlos o rechazar la modificación'
      using errcode = 'CDE01';
  end if;
  update public.project_modifications
     set status = 'retirada', decided_by = app.current_user_id(), decided_at = now()
   where id = p_modification_id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'modification_withdrawn', 'abierta', 'retirada',
    'project_modification', v_row.id, null, '{}'::jsonb, true);
  return v_row;
end;
$$;

-- Arquitectura rechaza la modificación: las versiones en revisión se devuelven y en obra
-- sigue valiendo lo aprobado antes.
create function app.reject_modification(p_modification_id uuid, p_note text)
returns public.project_modifications
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.project_modifications;
begin
  select * into v_row from public.project_modifications where id = p_modification_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La modificación no existe' using errcode = 'CDE04';
  end if;
  if not (app.is_admin() or (app.has_role('revision_tecnica') and app.has_project_role(v_row.project_id, 'revisor'))) then
    raise exception 'La modificación la rechaza Arquitectura' using errcode = '42501';
  end if;
  if v_row.status <> 'abierta' then
    raise exception 'La modificación ya está cerrada' using errcode = 'CDE01';
  end if;
  if nullif(btrim(p_note), '') is null then
    raise exception 'Indique el motivo del rechazo' using errcode = 'CDE01';
  end if;

  update public.document_versions v
     set cde_state = 'wip', reviewed_at = now(), rejected_at = now(), rejection_reason = btrim(p_note)
    from internal.modification_documents(v_row) md
    join public.documents d on d.id = md.document_id
   where v.id = d.current_version_id and v.cde_state = 'shared';
  update public.documents d set cde_state = 'wip'
    from internal.modification_documents(v_row) md
   where d.id = md.document_id and d.cde_state = 'shared';
  update public.project_modifications
     set status = 'rechazada', decided_by = app.current_user_id(), decided_at = now(), decision_note = btrim(p_note)
   where id = p_modification_id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'modification_rejected', 'abierta', 'rechazada',
    'project_modification', v_row.id, btrim(p_note), '{}'::jsonb, true);
  perform internal.notify_project(v_row.project_id, array['propietario', 'arquitecto', 'contratista'],
    'modification', 'Modificación rechazada', btrim(p_note));
  return v_row;
end;
$$;

-- Estado de las modificaciones del expediente para la UI.
create function app.modification_status(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_open public.project_modifications;
begin
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  v_open := internal.open_modification(p_project_id);
  return jsonb_build_object(
    'can_modify', v_project.phase = 'obra_activa' and v_project.procedure_track <> 'registro',
    'can_escalate', v_project.project_type = 'mantenimiento'
                    and v_project.phase in ('inicio_obra', 'obra_activa'),
    'open', case when v_open.id is null then null else jsonb_build_object(
      'id', v_open.id, 'reason', v_open.reason, 'opened_at', v_open.opened_at,
      'requested_by_me', v_open.requested_by = app.current_user_id(),
      'documents', coalesce((select jsonb_agg(to_jsonb(md)) from internal.modification_documents(v_open) md),
                            '[]'::jsonb)) end,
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

-- Mantenimiento → trámite mayor, antes de ampliar el alcance.
create function app.escalate_to_major(p_project_id uuid, p_new_type text, p_reason text)
returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_registration public.works_registrations;
  v_license public.licenses;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.is_project_submitter(p_project_id) or app.has_project_role(p_project_id, 'propietario')
          or app.is_property_owner(v_project.property_id)) then
    raise exception 'El cambio de trámite lo pide quien tramita el expediente' using errcode = '42501';
  end if;
  if v_project.project_type <> 'mantenimiento' then
    raise exception 'Solo un trámite de mantenimiento pasa a trámite mayor' using errcode = 'CDE01';
  end if;
  if v_project.phase not in ('inicio_obra', 'obra_activa') then
    raise exception 'El mantenimiento debe estar en inicio de obra o en obra' using errcode = 'CDE01';
  end if;
  if p_new_type not in ('remodelacion', 'anexo', 'obra_nueva') then
    raise exception 'El trámite mayor es remodelación, anexo u obra nueva' using errcode = '22023';
  end if;
  if nullif(btrim(p_reason), '') is null or char_length(btrim(p_reason)) < 5 then
    raise exception 'Indique el motivo del cambio' using errcode = 'CDE01';
  end if;

  v_license := internal.current_license(p_project_id);
  -- El Registro de Obra del mantenimiento queda en el historial; el trámite mayor hará el suyo.
  select * into v_registration from public.works_registrations where project_id = p_project_id for update;
  if v_registration.id is not null then
    perform internal.record_event(p_project_id, 'works_registration_superseded', null, null,
      'works_registration', v_registration.id, 'Registro de Obra del mantenimiento',
      to_jsonb(v_registration), false);
    update public.works_registrations
       set work_type = internal.default_work_type(p_new_type), estimated_end_date = null,
           owner_accepted_by = null, owner_accepted_at = null,
           contractor_accepted_by = null, contractor_accepted_at = null,
           no_objection_by = null, no_objection_at = null, no_objection_note = null,
           site_meeting_on = null, site_meeting_by = null, induction_on = null, induction_by = null,
           license_id = null, updated_by = app.current_user_id()
     where id = v_registration.id;
  end if;

  update public.projects
     set project_type = p_new_type, phase = 'anteproyecto', operational_status = 'en_revision'
   where id = p_project_id
  returning * into v_project;
  perform internal.record_event(p_project_id, 'track_escalated', 'mantenimiento', p_new_type, 'project',
    p_project_id, btrim(p_reason),
    jsonb_build_object('from', 'mantenimiento', 'to', p_new_type,
      'maintenance_license', v_license.license_number), true);
  perform internal.notify_project(p_project_id, array['revisor', 'control_obras'], 'track_escalated',
    'Mantenimiento convertido en trámite mayor',
    format('%s pasa a %s y vuelve a anteproyecto: %s', v_project.project_code, p_new_type, btrim(p_reason)));
  return v_project;
end;
$$;

revoke all on function app.open_modification(uuid, text) from public;
revoke all on function app.withdraw_modification(uuid) from public;
revoke all on function app.reject_modification(uuid, text) from public;
revoke all on function app.modification_status(uuid) from public;
revoke all on function app.escalate_to_major(uuid, text, text) from public;
grant execute on function app.open_modification(uuid, text) to cde_app;
grant execute on function app.withdraw_modification(uuid) to cde_app;
grant execute on function app.reject_modification(uuid, text) to cde_app;
grant execute on function app.modification_status(uuid) to cde_app;
grant execute on function app.escalate_to_major(uuid, text, text) to cde_app;

-- Quién sube cada categoría (copia de 0064 con las modificaciones de obra) ------------
create or replace function app.can_upload_category(p_project_id uuid, p_category text) returns boolean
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
  -- [0067] Modificación abierta con la obra activa: nuevas versiones del juego ejecutivo.
  v_modifying boolean := internal.modifying(p_project_id);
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
    when p_category = 'memoria_descriptiva' then
      v_is_submitter and (v_phase in ('anteproyecto', 'planos_tecnicos') or v_modifying)
    when p_category = any (internal.stage_package('anteproyecto')) then
      v_is_submitter and v_phase = 'anteproyecto'
    when p_category = 'paisajismo' then
      v_is_submitter and (v_phase in ('anteproyecto', 'planos_tecnicos') or v_modifying)
    when p_category in ('arquitectonico', 'estructural', 'electrico', 'hidrosanitario', 'climatizacion') then
      v_is_submitter and (v_phase = 'planos_tecnicos' or v_modifying)
    when p_category = 'contrato_energia' then
      v_is_submitter and v_phase = 'planos_tecnicos'
    when p_category = 'inicio_obra' then
      v_is_contractor and v_phase = 'inicio_obra'
    -- R3.1: comprobante de la tasa de licencia (lo sube el contratista o el propietario).
    when p_category = 'comprobante_tasa' then
      (v_is_contractor or v_is_owner) and v_phase = 'inicio_obra'
    when p_category in ('registro_obra', 'cronograma') then
      (v_is_contractor or v_is_owner or v_is_control) and v_phase in ('inicio_obra', 'obra_activa')
    when p_category in ('fotografia', 'reporte', 'inspeccion') then
      (v_is_contractor or v_is_control) and v_phase = 'obra_activa'
    when p_category = 'levantamiento_limites' then
      (v_is_architect or v_is_control or v_is_reviewer) and v_phase <> 'archivo'
    when p_category in ('acta_terminacion', 'as_built') then
      (v_is_contractor or v_is_control) and v_phase in ('obra_activa', 'cierre')
    when p_category = 'licencia' then
      v_is_control
    when p_category = 'legal' then
      v_is_reviewer or v_is_control
    -- R2.4: constancias de permisos de instituciones dominicanas: evidencia del propietario.
    when p_category = 'permiso_institucional' then
      (v_is_owner or v_is_submitter) and v_phase in ('planos_tecnicos', 'inicio_obra', 'obra_activa')
    -- La carta del Directorio la emite Administración (D1): solo admin, ya cubierto arriba.
    when p_category = 'carta_directorio' then
      false
    when p_category in ('cad', 'otro') then
      (v_is_architect or v_is_contractor or v_is_control or v_is_reviewer)
      and v_phase <> 'autorizacion_inicial'
    else false
  end;
end;
$$;

-- Revisión documental (copia de 0052 con la etapa «modificacion») ----------------------
create or replace function app.submit_workflow_review(
  p_project_id uuid,
  p_document_version_id uuid,
  p_workflow_stage text,
  p_decision text,
  p_comment text
) returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_project public.projects;
  v_document public.documents;
  v_version public.document_versions;
  v_member public.project_members;
  v_role text;
  v_decider boolean := false;
  v_discipline_ok boolean := false;
  v_department uuid;
  v_phase text;
  v_status text;
  v_discipline_dept text;
  v_publishes boolean;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if p_decision not in ('comentado', 'devuelto', 'aprobado', 'rechazado') then
    raise exception 'Decisión inválida' using errcode = 'CDE01';
  end if;
  if p_workflow_stage not in ('autorizacion', 'anteproyecto', 'planos_tecnicos', 'legal', 'inicio_obra', 'modificacion') then
    raise exception 'Etapa inválida' using errcode = 'CDE01';
  end if;
  if p_decision in ('devuelto', 'rechazado') and nullif(trim(p_comment), '') is null then
    raise exception 'Indica el motivo de la devolución o del rechazo' using errcode = 'CDE01';
  end if;

  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.id is null then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;

  select dv.* into v_version
  from public.document_versions dv
  join public.documents d on d.id = dv.document_id
  where dv.id = p_document_version_id and d.project_id = p_project_id;
  if v_version.id is null then
    raise exception 'La versión no pertenece al expediente' using errcode = 'CDE04';
  end if;
  select * into v_document from public.documents where id = v_version.document_id;

  if v_document.current_version_id <> v_version.id then
    raise exception 'Solo se puede revisar la versión vigente del documento' using errcode = 'CDE01';
  end if;
  if v_version.cde_state <> 'shared'
     and not (
       v_version.cde_state = 'published'
       and p_workflow_stage = 'planos_tecnicos'
       and v_document.category in ('electrico', 'hidrosanitario', 'paisajismo')
       and p_decision <> 'aprobado'
     ) then
    raise exception 'La versión no está sometida a revisión' using errcode = 'CDE01';
  end if;

  if (p_workflow_stage = 'autorizacion' and v_project.phase <> 'autorizacion_inicial')
     or (p_workflow_stage = 'anteproyecto' and v_project.phase <> 'anteproyecto')
     or (p_workflow_stage = 'planos_tecnicos' and v_project.phase <> 'planos_tecnicos')
     -- [0067] La modificación se revisa con la obra activa y la modificación abierta.
     or (p_workflow_stage = 'modificacion' and not internal.modifying(p_project_id)) then
    raise exception 'El expediente no está en la fase correspondiente a esta revisión' using errcode = 'CDE01';
  end if;

  if p_workflow_stage = 'autorizacion' and v_document.category <> 'autorizacion' then
    raise exception 'La revisión de autorización requiere una carta de autorización' using errcode = 'CDE01';
  end if;
  if p_workflow_stage = 'anteproyecto'
     and not (v_document.category = any (internal.stage_package('anteproyecto'))) then
    raise exception 'La revisión de anteproyecto requiere un documento del paquete de anteproyecto' using errcode = 'CDE01';
  end if;
  if p_workflow_stage in ('planos_tecnicos', 'modificacion')
     and not (v_document.category = any (internal.stage_package('planos_tecnicos'))) then
    raise exception 'La revisión técnica requiere un plano técnico' using errcode = 'CDE01';
  end if;
  -- [0011] Legal solo revisa documentos legales y cartas de autorización.
  if p_workflow_stage = 'legal' and v_document.category not in ('legal', 'autorizacion') then
    raise exception 'La revisión legal solo aplica a documentos legales o cartas de autorización'
      using errcode = 'CDE01';
  end if;

  -- Departamento de la disciplina cuando el documento es un plano de disciplina.
  v_discipline_dept := case when p_workflow_stage in ('planos_tecnicos', 'modificacion') then
    case v_document.category
      when 'electrico' then 'electrica'
      when 'hidrosanitario' then 'hidrosanitaria'
      when 'paisajismo' then 'paisajismo'
    end
  end;

  -- Quien revisa: administrador, o miembro "revisor" cuyo rol y departamento correspondan a la etapa.
  if app.is_admin() then
    -- [0011] El administrador revisa un plano de disciplina en nombre de su departamento
    -- (cuenta como la aprobación de esa disciplina y no avanza la fase).
    v_decider := v_discipline_dept is null;
    v_discipline_ok := v_discipline_dept is not null;
    select id into v_department from public.departments
    where slug = case when v_discipline_dept is not null then v_discipline_dept
                      when p_workflow_stage = 'legal' then 'legal'
                      when p_workflow_stage = 'inicio_obra' then 'control_obras'
                      else 'arquitectura' end;
  else
    for v_member in
      select pm.* from public.project_members pm
      where pm.project_id = p_project_id and pm.user_id = v_uid
        and pm.status = 'active' and pm.membership_role = 'revisor'
    loop
      for v_role in
        select ur.role_key from public.user_roles ur
        where ur.user_id = v_uid and ur.is_active and ur.department_id is not distinct from v_member.department_id
      loop
        if p_workflow_stage in ('autorizacion', 'anteproyecto') and v_role = 'revision_tecnica' then
          v_decider := true; v_department := v_member.department_id;
        elsif p_workflow_stage in ('planos_tecnicos', 'modificacion') and v_role = 'revision_tecnica' then
          v_decider := true; v_department := v_member.department_id;
        elsif p_workflow_stage in ('planos_tecnicos', 'modificacion') and (
              (v_role = 'electrica' and v_document.category = 'electrico')
           or (v_role = 'hidrosanitaria' and v_document.category = 'hidrosanitario')
           or (v_role = 'paisajismo' and v_document.category = 'paisajismo')) then
          v_discipline_ok := true; v_department := v_member.department_id;
        elsif p_workflow_stage = 'legal' and v_role = 'legal' then
          v_department := v_member.department_id;
          v_discipline_ok := true;
        end if;
      end loop;
    end loop;
  end if;

  if v_department is null or not (v_decider or v_discipline_ok) then
    raise exception 'No estás autorizado para esta revisión' using errcode = '42501';
  end if;
  -- Los planos de disciplina los aprueba su departamento; Revisión Técnica puede comentarlos
  -- o devolverlos (F4), pero no aprobarlos en su lugar.
  if v_decider and v_discipline_dept is not null and p_decision = 'aprobado' then
    raise exception 'El plano % lo aprueba su departamento; Revisión Técnica puede comentarlo o devolverlo',
      v_document.title using errcode = 'CDE01';
  end if;

  -- [0011] Planos técnicos → inicio de obra: cada plano de disciplina presente debe tener
  -- su versión vigente aprobada por su departamento antes de la aprobación final.
  v_publishes := v_decider or (v_discipline_ok and v_document.category <> 'autorizacion');

  insert into public.reviews (project_id, document_version_id, department_id, reviewer_id, workflow_stage, decision, comment)
  values (p_project_id, p_document_version_id, v_department, v_uid, p_workflow_stage, p_decision, nullif(trim(p_comment), ''));

  -- Estado de la version y del documento.
  if p_decision = 'aprobado' and v_publishes then
    update public.document_versions set cde_state = 'published', reviewed_at = now(), approved_at = now()
    where id = p_document_version_id;
    update public.documents set cde_state = 'published' where id = v_document.id;
  elsif p_decision in ('devuelto', 'rechazado') then
    update public.document_versions
    set cde_state = 'wip', reviewed_at = now(), rejected_at = now(), rejection_reason = nullif(trim(p_comment), '')
    where id = p_document_version_id;
    update public.documents set cde_state = 'wip' where id = v_document.id;
  else
    update public.document_versions set reviewed_at = now() where id = p_document_version_id;
  end if;

  -- Transicion de fase (solo decisiones de quien decide).
  v_phase := v_project.phase;
  v_status := v_project.operational_status;
  if v_decider and p_decision = 'aprobado' then
    if p_workflow_stage = 'autorizacion' then
      v_phase := internal.phase_after_authorization(v_project.project_type);
      v_status := case when v_phase = 'inicio_obra' then 'aprobado' else 'en_revision' end;
      update public.project_members set status = 'active', approved_by = v_uid
      where project_id = p_project_id and membership_role = 'arquitecto' and status = 'pending';
    end if;
  elsif v_decider and p_decision in ('devuelto', 'rechazado') then
    v_status := 'en_revision';
  end if;

  update public.projects
  set phase = v_phase,
      operational_status = v_status,
      cde_status = case when p_decision = 'aprobado' then 'shared' else cde_status end
  where id = p_project_id
  returning * into v_project;

  -- La etapa se cierra sola cuando está completa (requisitos, sin pendientes, disciplinas).
  if p_decision = 'aprobado' and p_workflow_stage in ('anteproyecto', 'planos_tecnicos') then
    v_project := internal.try_advance_stage(p_project_id, p_workflow_stage);
  end if;
  -- [0067] Con todo lo cargado aprobado, la modificación se cierra (la obra no se detuvo).
  if p_decision = 'aprobado' and p_workflow_stage = 'modificacion' then
    perform internal.try_close_modification(p_project_id);
  end if;

  perform internal.record_event(p_project_id, 'review_submitted', null, p_decision, 'document', v_document.id,
    nullif(trim(p_comment), ''),
    jsonb_build_object('stage', p_workflow_stage, 'version', v_version.version_number, 'document_title', v_document.title),
    false);
  return v_project;
end;
$$;

-- Verificación pública del QR (copia de 0063: vale la última versión aprobada) ----------
create or replace function app.verify_seal(p_token text) returns jsonb
language sql stable security definer set search_path = public, app, internal
as $$
  select jsonb_build_object(
    'project_code', pr.project_code,
    'property_code', p.property_code,
    'sector', p.sector,
    'project_type', pr.project_type,
    'phase', pr.phase,
    'document_title', d.title,
    'category', d.category,
    'version_number', v.version_number,
    'checksum_sha256', s.checksum_sha256,
    'sealed_at', s.sealed_at,
    -- [0067] En obra vale la última versión APROBADA (una nueva en revisión no la sustituye).
    'is_current', d.cde_state <> 'archive' and not exists (
      select 1 from public.document_versions nv
      where nv.document_id = d.id and nv.version_number > v.version_number and nv.approved_at is not null),
    'current_version_number', (select max(cv.version_number) from public.document_versions cv
                                where cv.document_id = d.id and cv.approved_at is not null),
    'license', (
      select jsonb_build_object(
        'license_type', l.license_type,
        'license_number', l.license_number,
        'status', case when l.status = 'issued' and l.expires_at < current_date then 'expired'
                       else l.status end,
        'expires_at', l.expires_at)
      from public.licenses l
      where l.project_id = pr.id and l.status <> 'draft'
      order by l.issued_at desc nulls last, l.created_at desc, l.id desc
      limit 1)
  )
  from public.sealed_versions s
  join public.document_versions v on v.id = s.document_version_id
  join public.documents d on d.id = v.document_id
  join public.projects pr on pr.id = s.project_id
  join public.properties p on p.id = pr.property_id
  where s.token = p_token
$$;
