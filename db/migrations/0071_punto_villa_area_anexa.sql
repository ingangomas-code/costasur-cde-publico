-- ==================================================================================
-- 0071 - Punto de villa y área anexa: validación de límites del título (R4.4)
--
-- Manual 2026 §1.1, §2.4 y §7.6; Convenios 2013 §3.6.5. Antes de diseñar o ejecutar una
-- intervención que pueda quedar fuera del título (huella o recuadro en un punto de villa,
-- linderos en un solar):
--   1. Confirmar el límite: Mensura lo valida con el levantamiento de límites.
--   2. Someter la propuesta: quien tramita sube el plano con lo existente y lo propuesto y
--      declara si algo queda fuera del límite.
--   3. Evaluación Costasur: Arquitectura (Dpto. Planificación y Diseño) decide si procede, si
--      requiere ajustes o si corresponde evaluar un área anexa; el área anexa la decide el
--      Directorio (Administración General, D1). La venta, si la hay, ocurre fuera del CDE.
--   4. Confirmación escrita: sin ella no se ejecuta nada fuera del límite.
-- En un punto de villa la validación es obligatoria para los trámites de kb → limites (provisional:
-- obra nueva, remodelación, anexo y paisajismo) antes de cerrar el anteproyecto. En un solar se
-- abre si aplica (quien tramita o Costasur). Una validación en curso impide cerrar la etapa,
-- emitir la licencia y cerrar la obra (G2).
-- ==================================================================================

create function internal.limits_setting(p_path text[]) returns jsonb
language sql stable security definer set search_path = kb
as $$ select value #> p_path from kb.settings where key = 'limites' $$;

create table public.boundary_validations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  status text not null default 'solicitada' check (status in (
    'solicitada', 'limite_confirmado', 'propuesta_sometida', 'evaluacion_anexa', 'confirmada', 'retirada'
  )),
  round integer not null default 1 check (round between 1 and 50),
  requested_by uuid references public.profiles (id) on delete set null,
  requested_at timestamptz not null default now(),
  request_note text check (char_length(request_note) <= 2000),
  -- 1. Límite confirmado por Mensura.
  limit_kind text check (limit_kind in ('huella', 'recuadro', 'linderos')),
  limit_note text check (char_length(limit_note) <= 2000),
  limit_confirmed_by uuid references public.profiles (id) on delete set null,
  limit_confirmed_at timestamptz,
  -- 2. Propuesta de quien tramita.
  proposal_outside boolean,
  proposal_description text check (char_length(proposal_description) <= 4000),
  proposal_submitted_by uuid references public.profiles (id) on delete set null,
  proposal_submitted_at timestamptz,
  -- 3. Evaluación de Arquitectura y, si aplica, del área anexa por el Directorio.
  evaluation_decision text check (evaluation_decision in ('procede', 'ajustes', 'area_anexa')),
  evaluation_note text check (char_length(evaluation_note) <= 2000),
  evaluated_by uuid references public.profiles (id) on delete set null,
  evaluated_at timestamptz,
  annex_decision text check (annex_decision in ('aprobada', 'no_posible')),
  annex_area_m2 numeric(10, 2) check (annex_area_m2 > 0),
  annex_note text check (char_length(annex_note) <= 2000),
  annex_decided_by uuid references public.profiles (id) on delete set null,
  annex_decided_at timestamptz,
  -- 4. Confirmación escrita (o retiro).
  confirmation_code text unique,
  confirmation_note text check (char_length(confirmation_note) <= 2000),
  confirmed_by uuid references public.profiles (id) on delete set null,
  confirmed_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index boundary_validations_active_idx on public.boundary_validations (project_id)
  where status not in ('confirmada', 'retirada');
create index boundary_validations_project_idx on public.boundary_validations (project_id, created_at desc, id desc);
create index boundary_validations_requested_by_idx on public.boundary_validations (requested_by);
create index boundary_validations_limit_confirmed_by_idx on public.boundary_validations (limit_confirmed_by);
create index boundary_validations_proposal_submitted_by_idx on public.boundary_validations (proposal_submitted_by);
create index boundary_validations_evaluated_by_idx on public.boundary_validations (evaluated_by);
create index boundary_validations_annex_decided_by_idx on public.boundary_validations (annex_decided_by);
create index boundary_validations_confirmed_by_idx on public.boundary_validations (confirmed_by);
alter table public.boundary_validations enable row level security;
create policy boundary_validations_read on public.boundary_validations for select to cde_app
  using (app.can_access_project(project_id));
grant select on public.boundary_validations to cde_app;

-- ---------------------------------------------------------------- Reglas
create function internal.boundary_active(p_project_id uuid) returns public.boundary_validations
language sql stable security definer set search_path = public
as $$
  select * from public.boundary_validations
  where project_id = p_project_id and status not in ('confirmada', 'retirada')
$$;

-- Punto de villa + tipo de trámite de kb → limites: la validación es obligatoria.
create function internal.boundary_required(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, internal
as $$
  select coalesce(pr.property_type = 'punto_de_villa'
           and coalesce(internal.limits_setting(array['tipos_obligatorios_punto_de_villa']), '[]'::jsonb)
               ? p.project_type, false)
  from public.projects p join public.properties pr on pr.id = p.property_id
  where p.id = p_project_id
$$;

-- Lo que falta por la validación de límites. p_stage = 'anteproyecto' también exige la
-- validación obligatoria del punto de villa.
create function internal.boundary_missing(p_project_id uuid, p_stage text) returns text[]
language plpgsql stable security definer set search_path = public, internal
as $$
begin
  if (internal.boundary_active(p_project_id)).id is not null then
    return array['Validación de límites del título en curso (Manual §2.4)'];
  end if;
  if p_stage = 'anteproyecto' and internal.boundary_required(p_project_id)
     and not exists (select 1 from public.boundary_validations b
                     where b.project_id = p_project_id and b.status = 'confirmada') then
    return array['Punto de villa: falta la confirmación escrita de los límites (huella o recuadro, Manual §2.4)'];
  end if;
  return '{}';
end;
$$;

-- Arquitectura del expediente (Dpto. Planificación y Diseño).
create function internal.is_design_reviewer(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.is_admin() or (app.has_role('revision_tecnica') and app.has_project_role(p_project_id, 'revisor'))
$$;

-- Lado de quien tramita: tramitador, propietario o contratista.
create function internal.is_boundary_applicant(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.is_project_submitter(p_project_id)
      or app.has_project_role(p_project_id, 'propietario')
      or app.has_project_role(p_project_id, 'contratista')
$$;

-- Levantamiento de límites cargado desde p_since. p_applicant: solo el de quien tramita (el plano
-- con lo existente y lo propuesto), no el levantamiento de Mensura.
create function internal.boundary_plan_since(p_project_id uuid, p_since timestamptz, p_applicant boolean)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.documents d join public.document_versions v on v.document_id = d.id
    where d.project_id = p_project_id and d.category = 'levantamiento_limites'
      and d.cde_state <> 'archive' and v.created_at >= p_since
      and (not p_applicant or not exists (
        select 1 from public.user_roles ur
        where ur.user_id = v.uploaded_by and ur.role_key = 'mensura' and ur.is_active))
  )
$$;

create function internal.boundary_confirm(p_row public.boundary_validations, p_note text)
returns public.boundary_validations
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.boundary_validations;
  v_code text;
begin
  select format('VL-%s-%s', p.project_code, p_row.round) into v_code
  from public.projects p where p.id = p_row.project_id;
  update public.boundary_validations
     set status = 'confirmada', confirmation_code = v_code, confirmation_note = p_note,
         confirmed_by = app.current_user_id(), confirmed_at = now(), closed_at = now()
   where id = p_row.id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'boundary_confirmed', p_row.status, 'confirmada',
    'boundary_validation', v_row.id, p_note, jsonb_build_object('code', v_code,
      'annex_area_m2', v_row.annex_area_m2), true);
  perform internal.notify_project(v_row.project_id, array['propietario', 'arquitecto', 'contratista', 'control_obras'],
    'boundary_confirmed', 'Confirmación escrita de límites',
    format('%s: %s', v_code, p_note));
  return v_row;
end;
$$;

-- ---------------------------------------------------------------- 1. Solicitar
create function app.request_boundary_validation(p_project_id uuid, p_note text)
returns public.boundary_validations
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_row public.boundary_validations;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (internal.is_boundary_applicant(p_project_id) or internal.is_design_reviewer(p_project_id)
          or app.is_control(p_project_id)) then
    raise exception 'La validación de límites la pide quien tramita o Costasur' using errcode = '42501';
  end if;
  if v_project.phase in ('cierre', 'archivo') then
    raise exception 'La validación de límites se pide antes del cierre de la obra' using errcode = 'CDE01';
  end if;
  if (internal.boundary_active(p_project_id)).id is not null then
    raise exception 'Ya hay una validación de límites en curso' using errcode = 'CDE01';
  end if;

  insert into public.boundary_validations (project_id, requested_by, request_note, round)
  values (p_project_id, app.current_user_id(), nullif(btrim(p_note), ''),
          1 + (select count(*) from public.boundary_validations where project_id = p_project_id))
  returning * into v_row;
  -- Mensura entra al expediente para confirmar el límite con el levantamiento.
  perform internal.assign_members(p_project_id, array['mensura'], 'revisor', app.current_user_id());
  perform internal.record_event(p_project_id, 'boundary_requested', null, 'solicitada',
    'boundary_validation', v_row.id, v_row.request_note, '{}'::jsonb, true);
  perform internal.notify_project(p_project_id, array['revisor'], 'boundary_requested',
    'Validación de límites solicitada',
    format('%s: Mensura confirma el límite del título con el levantamiento.', v_project.project_code));
  return v_row;
end;
$$;

-- ---------------------------------------------------------------- 1b. Mensura confirma el límite
create function app.confirm_boundary_limit(p_validation_id uuid, p_kind text, p_note text)
returns public.boundary_validations
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.boundary_validations;
  v_villa boolean;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.boundary_validations where id = p_validation_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La validación no existe' using errcode = 'CDE04';
  end if;
  if not internal.is_survey_team(v_row.project_id) then
    raise exception 'El límite lo confirma Mensura' using errcode = '42501';
  end if;
  if v_row.status <> 'solicitada' then
    raise exception 'El límite ya está confirmado' using errcode = 'CDE01';
  end if;
  select pr.property_type = 'punto_de_villa' into v_villa
  from public.projects p join public.properties pr on pr.id = p.property_id where p.id = v_row.project_id;
  if p_kind is null or (v_villa and p_kind not in ('huella', 'recuadro'))
     or (not v_villa and p_kind <> 'linderos') then
    raise exception 'Límite inválido: huella o recuadro en un punto de villa, linderos en un solar'
      using errcode = '22023';
  end if;
  if not internal.boundary_plan_since(v_row.project_id, '-infinity', false) then
    raise exception 'Falta el levantamiento de límites en el expediente' using errcode = 'CDE01';
  end if;

  update public.boundary_validations
     set status = 'limite_confirmado', limit_kind = p_kind, limit_note = nullif(btrim(p_note), ''),
         limit_confirmed_by = app.current_user_id(), limit_confirmed_at = now()
   where id = v_row.id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'boundary_limit_confirmed', 'solicitada', 'limite_confirmado',
    'boundary_validation', v_row.id, v_row.limit_note, jsonb_build_object('kind', p_kind), true);
  perform internal.notify_project(v_row.project_id, array['propietario', 'arquitecto', 'contratista'],
    'boundary_limit_confirmed', 'Mensura confirmó el límite del título',
    'Suba el plano con lo existente y lo propuesto, marcando el límite, y sométalo.');
  return v_row;
end;
$$;

-- ---------------------------------------------------------------- 2. Someter la propuesta
create function app.submit_boundary_proposal(p_validation_id uuid, p_outside boolean, p_description text)
returns public.boundary_validations
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.boundary_validations;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.boundary_validations where id = p_validation_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La validación no existe' using errcode = 'CDE04';
  end if;
  if not internal.is_boundary_applicant(v_row.project_id) then
    raise exception 'La propuesta la somete quien tramita' using errcode = '42501';
  end if;
  if v_row.status <> 'limite_confirmado' then
    raise exception 'La propuesta se somete con el límite confirmado por Mensura' using errcode = 'CDE01';
  end if;
  if p_outside is null then
    raise exception 'Indique si algo queda fuera del límite' using errcode = '22023';
  end if;
  if p_outside and char_length(coalesce(btrim(p_description), '')) < 5 then
    raise exception 'Describa lo que queda fuera del límite' using errcode = 'CDE01';
  end if;
  if not internal.boundary_plan_since(v_row.project_id,
       greatest(v_row.limit_confirmed_at, coalesce(v_row.evaluated_at, '-infinity'),
                coalesce(v_row.annex_decided_at, '-infinity')), true) then
    raise exception 'Suba el plano con lo existente y lo propuesto, marcando el límite (levantamiento de límites)'
      using errcode = 'CDE01';
  end if;

  update public.boundary_validations
     set status = 'propuesta_sometida', proposal_outside = p_outside,
         proposal_description = nullif(btrim(p_description), ''),
         proposal_submitted_by = app.current_user_id(), proposal_submitted_at = now()
   where id = v_row.id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'boundary_proposal_submitted', 'limite_confirmado',
    'propuesta_sometida', 'boundary_validation', v_row.id, v_row.proposal_description,
    jsonb_build_object('outside', p_outside), true);
  perform internal.notify_project(v_row.project_id, array['revisor'], 'boundary_proposal',
    'Propuesta de límites para evaluar',
    case when p_outside then 'Hay intervención fuera del límite del título.' else 'Todo dentro del límite del título.' end);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------- 3. Evaluación de Arquitectura
create function app.evaluate_boundary_proposal(p_validation_id uuid, p_decision text, p_note text)
returns public.boundary_validations
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.boundary_validations;
  v_note text := nullif(btrim(p_note), '');
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.boundary_validations where id = p_validation_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La validación no existe' using errcode = 'CDE04';
  end if;
  if not internal.is_design_reviewer(v_row.project_id) then
    raise exception 'La propuesta la evalúa Arquitectura' using errcode = '42501';
  end if;
  if v_row.status <> 'propuesta_sometida' then
    raise exception 'No hay una propuesta sometida' using errcode = 'CDE01';
  end if;
  if p_decision not in ('procede', 'ajustes', 'area_anexa') then
    raise exception 'Decisión inválida' using errcode = '22023';
  end if;
  if p_decision = 'procede' and v_row.proposal_outside then
    raise exception 'Hay intervención fuera del límite: pida ajustes o evalúe un área anexa' using errcode = 'CDE01';
  end if;
  if p_decision = 'area_anexa' and not v_row.proposal_outside then
    raise exception 'El área anexa se evalúa cuando algo queda fuera del límite' using errcode = 'CDE01';
  end if;
  if p_decision <> 'procede' and char_length(coalesce(v_note, '')) < 5 then
    raise exception 'Explique la decisión' using errcode = 'CDE01';
  end if;

  update public.boundary_validations
     set evaluation_decision = p_decision, evaluation_note = v_note,
         evaluated_by = app.current_user_id(), evaluated_at = now(),
         status = case p_decision when 'ajustes' then 'limite_confirmado'
                                  when 'area_anexa' then 'evaluacion_anexa' else status end
   where id = v_row.id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'boundary_evaluated', 'propuesta_sometida', v_row.status,
    'boundary_validation', v_row.id, v_note, jsonb_build_object('decision', p_decision), true);
  if p_decision = 'procede' then
    v_row := internal.boundary_confirm(v_row,
      coalesce(v_note, 'La propuesta queda dentro del límite del título.'));
  elsif p_decision = 'ajustes' then
    perform internal.notify_project(v_row.project_id, array['propietario', 'arquitecto', 'contratista'],
      'boundary_adjust', 'Ajuste la propuesta al límite del título', v_note);
  else
    perform internal.notify_project(v_row.project_id, array['propietario', 'arquitecto'],
      'boundary_annex', 'Evaluación de área anexa',
      'Arquitectura pasó la propuesta al Directorio para evaluar el área anexa. No ejecute nada fuera del límite.');
  end if;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------- 3b. Área anexa (Directorio)
create function app.decide_annex_area(p_validation_id uuid, p_decision text, p_area_m2 numeric, p_note text)
returns public.boundary_validations
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.boundary_validations;
  v_note text := nullif(btrim(p_note), '');
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.boundary_validations where id = p_validation_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La validación no existe' using errcode = 'CDE04';
  end if;
  if not app.is_admin() then
    raise exception 'El área anexa la decide el Directorio de Planificación' using errcode = '42501';
  end if;
  if v_row.status <> 'evaluacion_anexa' then
    raise exception 'No hay un área anexa en evaluación' using errcode = 'CDE01';
  end if;
  if p_decision not in ('aprobada', 'no_posible') then
    raise exception 'Decisión inválida' using errcode = '22023';
  end if;
  if char_length(coalesce(v_note, '')) < 5 then
    raise exception 'Explique la decisión' using errcode = 'CDE01';
  end if;
  if p_decision = 'aprobada' and (p_area_m2 is null or p_area_m2 <= 0) then
    raise exception 'Indique el área anexa en m²' using errcode = '22023';
  end if;

  update public.boundary_validations
     set annex_decision = p_decision, annex_note = v_note,
         annex_area_m2 = case when p_decision = 'aprobada' then p_area_m2 end,
         annex_decided_by = app.current_user_id(), annex_decided_at = now(),
         status = case p_decision when 'no_posible' then 'limite_confirmado' else status end
   where id = v_row.id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'annex_area_decided', 'evaluacion_anexa',
    case p_decision when 'aprobada' then 'confirmada' else 'limite_confirmado' end,
    'boundary_validation', v_row.id, v_note, jsonb_build_object('decision', p_decision, 'area_m2', p_area_m2), true);
  if p_decision = 'aprobada' then
    v_row := internal.boundary_confirm(v_row, format('Área anexa aprobada (%s m²): %s', p_area_m2, v_note));
  else
    perform internal.notify_project(v_row.project_id, array['propietario', 'arquitecto', 'contratista'],
      'boundary_adjust', 'El área anexa no es posible',
      format('Ajuste la propuesta para quedar dentro del límite del título: %s', v_note));
  end if;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------- Retirar
create function app.withdraw_boundary_validation(p_validation_id uuid, p_note text)
returns public.boundary_validations
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.boundary_validations;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.boundary_validations where id = p_validation_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La validación no existe' using errcode = 'CDE04';
  end if;
  if not (v_row.requested_by = app.current_user_id() or internal.is_design_reviewer(v_row.project_id)) then
    raise exception 'La retira quien la pidió o Arquitectura' using errcode = '42501';
  end if;
  if v_row.status not in ('solicitada', 'limite_confirmado') then
    raise exception 'Con una propuesta en evaluación no se retira' using errcode = 'CDE01';
  end if;
  update public.boundary_validations
     set status = 'retirada', closed_at = now(), confirmation_note = nullif(btrim(p_note), '')
   where id = v_row.id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'boundary_withdrawn', null, 'retirada',
    'boundary_validation', v_row.id, v_row.confirmation_note, '{}'::jsonb, true);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------- Estado
create function app.boundary_status(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_villa boolean;
  v_active public.boundary_validations;
  v_applicant boolean;
  v_since timestamptz;
begin
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  select pr.property_type = 'punto_de_villa' into v_villa from public.properties pr where pr.id = v_project.property_id;
  v_active := internal.boundary_active(p_project_id);
  v_applicant := internal.is_boundary_applicant(p_project_id);
  v_since := greatest(v_active.limit_confirmed_at, coalesce(v_active.evaluated_at, '-infinity'),
                      coalesce(v_active.annex_decided_at, '-infinity'));
  return jsonb_build_object(
    'villa_point', coalesce(v_villa, false),
    'required', internal.boundary_required(p_project_id),
    'confirmed', exists (select 1 from public.boundary_validations b
                         where b.project_id = p_project_id and b.status = 'confirmada'),
    'has_survey_plan', internal.boundary_plan_since(p_project_id, '-infinity', false),
    'proposal_plan_ready', v_active.limit_confirmed_at is not null
                           and internal.boundary_plan_since(p_project_id, v_since, true),
    'can', jsonb_build_object(
      'request', v_active.id is null and v_project.phase not in ('cierre', 'archivo')
                 and (v_applicant or internal.is_design_reviewer(p_project_id) or app.is_control(p_project_id)),
      'confirm_limit', coalesce(v_active.status = 'solicitada', false) and internal.is_survey_team(p_project_id),
      'submit_proposal', coalesce(v_active.status = 'limite_confirmado', false) and v_applicant,
      'evaluate', coalesce(v_active.status = 'propuesta_sometida', false)
                  and internal.is_design_reviewer(p_project_id),
      'decide_annex', coalesce(v_active.status = 'evaluacion_anexa', false) and app.is_admin(),
      'withdraw', coalesce(v_active.status in ('solicitada', 'limite_confirmado'), false)
                  and (coalesce(v_active.requested_by = app.current_user_id(), false)
                       or internal.is_design_reviewer(p_project_id))
    ),
    'active', case when v_active.id is null then null else to_jsonb(v_active) end,
    'history', coalesce((
      select jsonb_agg(to_jsonb(b) order by b.created_at desc, b.id desc)
      from public.boundary_validations b
      where b.project_id = p_project_id and b.status in ('confirmada', 'retirada')), '[]'::jsonb)
  );
end;
$$;

revoke all on function app.request_boundary_validation(uuid, text) from public;
revoke all on function app.confirm_boundary_limit(uuid, text, text) from public;
revoke all on function app.submit_boundary_proposal(uuid, boolean, text) from public;
revoke all on function app.evaluate_boundary_proposal(uuid, text, text) from public;
revoke all on function app.decide_annex_area(uuid, text, numeric, text) from public;
revoke all on function app.withdraw_boundary_validation(uuid, text) from public;
revoke all on function app.boundary_status(uuid) from public;
grant execute on function app.request_boundary_validation(uuid, text) to cde_app;
grant execute on function app.confirm_boundary_limit(uuid, text, text) to cde_app;
grant execute on function app.submit_boundary_proposal(uuid, boolean, text) to cde_app;
grant execute on function app.evaluate_boundary_proposal(uuid, text, text) to cde_app;
grant execute on function app.decide_annex_area(uuid, text, numeric, text) to cde_app;
grant execute on function app.withdraw_boundary_validation(uuid, text) to cde_app;
grant execute on function app.boundary_status(uuid) to cde_app;

-- ---------------------------------------------------------------- Gates (copias de 0070, 0069 y 0067)
create or replace function internal.stage_missing(p_project_id uuid, p_stage text) returns text[]
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_type text;
  v_package text[];
  v_missing text[] := '{}';
  v_full_package boolean := false;
begin
  select project_type into v_type from public.projects where id = p_project_id;
  v_package := internal.stage_package(p_stage);

  -- F2: ningún documento del paquete devuelto o pendiente de revisión.
  v_missing := v_missing || coalesce((
    select array_agg(format('%s: %s', d.title,
             case d.cde_state when 'wip' then 'devuelto o en borrador' else 'pendiente de revisión' end)
           order by d.title)
    from public.documents d
    where d.project_id = p_project_id and d.category = any (v_package) and d.cde_state in ('wip', 'shared')
  ), '{}');

  -- F1/F6: requisitos mínimos. En anteproyecto, un «anteproyecto completo» publicado cubre los
  -- demás requisitos, pero el Formulario de Entrega se exige siempre.
  if p_stage = 'anteproyecto' then
    v_full_package := exists (
      select 1 from public.documents d
      where d.project_id = p_project_id and d.category = 'anteproyecto' and d.cde_state = 'published'
    );
  end if;
  v_missing := v_missing || coalesce((
    select array_agg(format('Falta documento publicado de la categoría %s', sr.category) order by sr.category)
    from public.stage_requirements sr
    where sr.workflow_stage = p_stage
      and (sr.project_type is null or sr.project_type = v_type)
      and (not v_full_package or sr.category = 'formulario_entrega')
      and not exists (
        select 1 from public.documents d
        where d.project_id = p_project_id and d.category = sr.category and d.cde_state = 'published'
      )
  ), '{}');

  -- Disciplinas: cada plano eléctrico, hidrosanitario o de paisajismo aprobado por su departamento.
  if p_stage = 'planos_tecnicos' then
    v_missing := v_missing || coalesce((
      select array_agg(format('%s: falta aprobación de %s', d.title, dep.name) order by d.title)
      from public.documents d
      join public.departments dep on dep.slug = case d.category
        when 'electrico' then 'electrica'
        when 'hidrosanitario' then 'hidrosanitaria'
        when 'paisajismo' then 'paisajismo'
      end
      where d.project_id = p_project_id
        and d.cde_state <> 'archive'
        and not exists (
          select 1 from public.reviews r
          where r.document_version_id = d.current_version_id
            and r.workflow_stage = 'planos_tecnicos'
            and r.decision = 'aprobado'
            and r.department_id = dep.id
        )
    ), '{}');
  end if;

  -- R2.4: coherencia con el anteproyecto. En la vía mayor, planos técnicos no cierra sin el
  -- programa de áreas del proyecto ejecutivo declarado y dentro del umbral.
  if p_stage = 'planos_tecnicos'
     and (select procedure_track from public.projects where id = p_project_id) = 'mayor'
     and not exists (select 1 from public.project_executive_areas a
                      where a.project_id = p_project_id and a.accepted) then
    v_missing := v_missing || 'Falta el programa de áreas del proyecto ejecutivo (coherencia con el anteproyecto)'::text;
  end if;
  -- [0070] Paneles: la ficha de instalación sometida (criterios del Manual §X.2).
  if p_stage = 'planos_tecnicos' and v_type = 'paneles_solares'
     and not exists (select 1 from public.solar_panel_specs s
                     where s.project_id = p_project_id and s.submitted_at is not null) then
    v_missing := v_missing || 'Falta la ficha de instalación de paneles'::text;
  end if;
  -- [0071] Validación de límites del título (Manual §2.4): en curso, u obligatoria en un punto de villa.
  v_missing := v_missing || internal.boundary_missing(p_project_id, p_stage);
  return v_missing;
end;
$$;

create or replace function internal.registration_missing(p_project_id uuid) returns text[]
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_row public.works_registrations;
  v_missing text[] := '{}';
  v_contractor uuid := internal.project_contractor(p_project_id);
  v_track text := (select procedure_track from public.projects where id = p_project_id);
begin
  select * into v_row from public.works_registrations where project_id = p_project_id;
  if v_contractor is null then
    v_missing := v_missing || 'El propietario no ha autorizado al contratista'::text;
  end if;
  if v_row.id is null or v_row.estimated_end_date is null then
    v_missing := v_missing || 'Datos de la obra: tipo y fecha estimada de conclusión'::text;
  end if;
  if v_row.id is null or nullif(trim(v_row.contractor_tax_id), '') is null
     or nullif(trim(v_row.contractor_representative), '') is null then
    v_missing := v_missing || 'Datos del contratista: RNC o cédula y representante'::text;
  end if;
  if v_row.id is null or nullif(trim(v_row.platform_code), '') is null then
    v_missing := v_missing || 'Código de la plataforma de contratistas'::text;
  end if;
  if not exists (select 1 from public.documents d where d.project_id = p_project_id
                  and d.category = 'cronograma' and d.cde_state <> 'archive') then
    v_missing := v_missing || 'Cronograma de construcción'::text;
  end if;
  if not exists (select 1 from public.documents d where d.project_id = p_project_id
                  and d.category = 'comprobante_tasa' and d.cde_state <> 'archive') then
    v_missing := v_missing || 'Comprobante de la tasa de licencia'::text;
  end if;
  if v_row.owner_accepted_at is null then
    v_missing := v_missing || 'Aceptación del propietario'::text;
  end if;
  if v_row.contractor_accepted_at is null then
    v_missing := v_missing || 'Aceptación del contratista'::text;
  end if;
  if v_row.no_objection_at is null then
    v_missing := v_missing || 'No objeción interna (Control de Obras)'::text;
  end if;
  -- [0070] Obra menor (vía registro): descripción de los trabajos y alcance validado por
  -- Control de Obras en lugar de la reunión en sitio (Manual §2.4).
  if v_track = 'registro' then
    if v_row.id is null or nullif(trim(v_row.scope_description), '') is null then
      v_missing := v_missing || 'Descripción detallada de los trabajos'::text;
    end if;
    if v_row.scope_validated_at is null then
      v_missing := v_missing || 'Alcance validado como obra menor (Control de Obras)'::text;
    end if;
  elsif v_row.site_meeting_on is null then
    v_missing := v_missing || 'Reunión de inicio en sitio'::text;
  end if;
  if coalesce(v_row.induction_required, false) and v_row.induction_on is null then
    v_missing := v_missing || 'Inducción del contratista nuevo'::text;
  end if;
  -- [0071] Nada fuera del límite sin la confirmación escrita (Manual §2.4 paso 4).
  v_missing := v_missing || internal.boundary_missing(p_project_id, 'inicio_obra');
  return v_missing;
end;
$$;

create or replace function internal.closure_missing(p_project_id uuid) returns text[]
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
  -- [0071] Validación de límites en curso.
  v_missing := v_missing || internal.boundary_missing(p_project_id, 'cierre');
  return v_missing;
end;
$$;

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
    -- [0071] También quien tramita, el propietario o el contratista: el plano con lo existente y
    -- lo propuesto (Manual §2.4 paso 2).
    when p_category = 'levantamiento_limites' then
      (v_is_architect or v_is_submitter or v_is_owner or v_is_contractor or v_is_control or v_is_reviewer)
      and v_phase <> 'archivo'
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
