-- =============================================================================
-- 0056 · Autorización del propietario con evidencia tipificada (R2.1)
--
-- La autorización del propietario es el primer gate del trámite. Se registra con su
-- evidencia, de la más fuerte a la más débil:
--   * cde    — el propietario la confirma dentro del CDE. Es su propio acto: abre la fase
--              siguiente sin pasar por Revisión Técnica.
--   * correo — correo del propietario, cargado como documento de autorización.
--   * carta  — carta firmada (plantilla en fixtures/costasur/plantillas).
-- Correo y carta siguen el camino de siempre: Revisión Técnica aprueba el documento y la
-- autorización queda vigente. Si el remitente del correo no es el correo registrado del
-- propietario, se avisa (G1: avisa, no bloquea; decide Revisión Técnica).
--
-- Campos: profesional autorizado, su CODIA o RNC, alcance (anteproyecto · técnicos ·
-- registro · todo), fecha y quién puede someter (tramitador, R1.4).
-- Las cartas aprobadas antes de 0056 no tienen evidencia tipificada: siguen valiendo.
-- =============================================================================

create table public.project_authorizations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete restrict,
  evidence_type text not null check (evidence_type in ('cde', 'correo', 'carta')),
  professional_id uuid not null references public.profiles (id) on delete restrict,
  professional_license text check (professional_license is null or length(trim(professional_license)) between 3 and 40),
  scope text not null default 'todo' check (scope in ('anteproyecto', 'tecnicos', 'registro', 'todo')),
  authorized_on date not null default current_date,
  -- Quién puede someter (tramitadores, R1.4). Vacío: el profesional autorizado.
  submitter_ids uuid[] not null default '{}',
  document_id uuid references public.documents (id) on delete restrict,
  sender_email text,
  -- Solo para correo: si el remitente coincide con el correo registrado del propietario.
  sender_matches boolean,
  status text not null default 'pendiente'
    check (status in ('pendiente', 'vigente', 'rechazada', 'revocada')),
  confirmed_at timestamptz,
  confirmed_by uuid references public.profiles (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint project_authorizations_document check (
    (evidence_type = 'cde' and document_id is null)
    or (evidence_type in ('correo', 'carta') and document_id is not null)
  ),
  constraint project_authorizations_sender check (
    evidence_type = 'correo' or (sender_email is null and sender_matches is null)
  )
);
create unique index project_authorizations_vigente_idx
  on public.project_authorizations (project_id) where status = 'vigente';
create index project_authorizations_project_idx
  on public.project_authorizations (project_id, created_at desc, id desc);
create index project_authorizations_professional_idx on public.project_authorizations (professional_id);
create index project_authorizations_document_idx on public.project_authorizations (document_id);
create index project_authorizations_confirmed_by_idx on public.project_authorizations (confirmed_by);
create index project_authorizations_created_by_idx on public.project_authorizations (created_by);

alter table public.project_authorizations enable row level security;
-- La ven los participantes del expediente y los departamentos que lo revisan, además del
-- profesional autorizado y de quien la registró (el arquitecto sigue pendiente hasta entonces).
create policy project_authorizations_read on public.project_authorizations for select to cde_app
  using (app.can_access_project(project_id)
         or professional_id = app.current_user_id()
         or created_by = app.current_user_id());
grant select on public.project_authorizations to cde_app;

-- Profesionales que el propietario puede autorizar: arquitecto o contratista del expediente.
create function internal.authorizable_professional(p_project_id uuid, p_user_id uuid) returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.project_members pm
    where pm.project_id = p_project_id and pm.user_id = p_user_id
      and pm.membership_role in ('arquitecto', 'contratista') and pm.status in ('pending', 'active')
  )
$$;

-- Tramitadores: el profesional por defecto; si se indican, uno o dos entre el profesional y
-- el propietario (las mismas reglas que app.set_project_submitters).
create function internal.authorization_submitters(p_project_id uuid, p_professional uuid, p_ids uuid[])
returns uuid[]
language plpgsql stable security definer set search_path = public
as $$
declare
  v_ids uuid[] := coalesce(nullif(p_ids, '{}'), array[p_professional]);
  v_owner uuid := (select pm.user_id from public.project_members pm
                    where pm.project_id = p_project_id and pm.membership_role = 'propietario'
                      and pm.status = 'active' limit 1);
begin
  if cardinality(v_ids) > 2 or cardinality(v_ids) <> cardinality(array(select distinct unnest(v_ids))) then
    raise exception 'Indica uno o dos tramitadores distintos' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_ids) u where u <> p_professional and u is distinct from v_owner) then
    raise exception 'Solo pueden someter el profesional autorizado o el propietario' using errcode = 'CDE01';
  end if;
  return v_ids;
end;
$$;

-- Deja vigente una autorización: activa al profesional, marca a los tramitadores y abre la
-- fase que sigue según la vía del trámite (internal.phase_after_authorization).
create function internal.apply_authorization(p_authorization_id uuid, p_advance boolean)
returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_auth public.project_authorizations;
  v_project public.projects;
  v_phase text;
begin
  update public.project_authorizations
     set status = 'vigente', confirmed_at = now(), confirmed_by = app.current_user_id()
   where id = p_authorization_id
  returning * into v_auth;

  update public.project_members set status = 'active', approved_by = app.current_user_id()
   where project_id = v_auth.project_id and user_id = v_auth.professional_id
     and membership_role in ('arquitecto', 'contratista') and status = 'pending';
  update public.project_members set can_submit = false
   where project_id = v_auth.project_id and can_submit
     and not (user_id = any (v_auth.submitter_ids));
  update public.project_members set can_submit = true
   where project_id = v_auth.project_id and user_id = any (v_auth.submitter_ids)
     and status <> 'revoked' and membership_role in ('arquitecto', 'contratista', 'propietario');

  select * into v_project from public.projects where id = v_auth.project_id;
  if p_advance and v_project.phase = 'autorizacion_inicial' then
    v_phase := internal.phase_after_authorization(v_project.project_type);
    update public.projects
       set phase = v_phase,
           operational_status = case when v_phase = 'inicio_obra' then 'aprobado' else 'en_revision' end
     where id = v_auth.project_id
    returning * into v_project;
  end if;

  perform internal.record_event(v_auth.project_id, 'authorization_confirmed', null, v_project.phase,
    'project', v_auth.project_id, null,
    jsonb_build_object('evidence_type', v_auth.evidence_type, 'scope', v_auth.scope,
                       'professional_id', v_auth.professional_id,
                       'submitter_ids', to_jsonb(v_auth.submitter_ids)), true);
  return v_project;
end;
$$;

-- El propietario confirma la autorización dentro del CDE (la evidencia más fuerte).
create function app.confirm_owner_authorization(
  p_project_id uuid,
  p_professional_id uuid,
  p_license text,
  p_scope text,
  p_submitter_ids uuid[]
) returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_id uuid;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.has_project_role(p_project_id, 'propietario') then
    raise exception 'Solo el propietario confirma su autorización' using errcode = '42501';
  end if;
  if v_project.phase <> 'autorizacion_inicial' then
    raise exception 'El expediente ya pasó la autorización inicial' using errcode = 'CDE01';
  end if;
  if not internal.authorizable_professional(p_project_id, p_professional_id) then
    raise exception 'El profesional debe ser el arquitecto o el contratista del expediente' using errcode = 'CDE01';
  end if;

  insert into public.project_authorizations (
    project_id, evidence_type, professional_id, professional_license, scope, submitter_ids, created_by
  ) values (
    p_project_id, 'cde', p_professional_id, nullif(trim(p_license), ''), coalesce(p_scope, 'todo'),
    internal.authorization_submitters(p_project_id, p_professional_id, p_submitter_ids),
    app.current_user_id()
  ) returning id into v_id;

  -- Una evidencia pendiente (correo o carta) queda sustituida por la confirmación.
  update public.project_authorizations set status = 'revocada'
   where project_id = p_project_id and status = 'pendiente';

  return internal.apply_authorization(v_id, true);
end;
$$;

-- Quien carga la carta o el correo tipifica su evidencia. Revisión Técnica la valida al
-- aprobar el documento. Devuelve la fila: sender_matches = false es el aviso del correo.
create function app.register_authorization_evidence(
  p_project_id uuid,
  p_document_id uuid,
  p_evidence_type text,
  p_sender_email text,
  p_professional_id uuid,
  p_license text,
  p_scope text,
  p_authorized_on date,
  p_submitter_ids uuid[]
) returns public.project_authorizations
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.project_authorizations;
  v_owner_email text;
  v_sender text := nullif(lower(trim(p_sender_email)), '');
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects where id = p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if app.project_phase(p_project_id) <> 'autorizacion_inicial' then
    raise exception 'El expediente ya pasó la autorización inicial' using errcode = 'CDE01';
  end if;
  -- Quien puede cargar la carta puede tipificarla (propietario o arquitecto, aun pendiente).
  if not app.can_upload_category(p_project_id, 'autorizacion') then
    raise exception 'No puedes registrar la autorización de este expediente' using errcode = '42501';
  end if;
  if p_evidence_type not in ('correo', 'carta') then
    raise exception 'La evidencia es un correo o una carta firmada' using errcode = '22023';
  end if;
  if not exists (select 1 from public.documents d
                  where d.id = p_document_id and d.project_id = p_project_id
                    and d.category = 'autorizacion' and d.cde_state <> 'archive') then
    raise exception 'El documento no es una autorización de este expediente' using errcode = 'CDE01';
  end if;
  if p_evidence_type = 'correo' and (v_sender is null or v_sender !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'Indica el correo del remitente' using errcode = '22023';
  end if;
  if p_authorized_on is null or p_authorized_on > current_date then
    raise exception 'La fecha de la autorización no puede ser futura' using errcode = 'CDE01';
  end if;
  if not internal.authorizable_professional(p_project_id, p_professional_id) then
    raise exception 'El profesional debe ser el arquitecto o el contratista del expediente' using errcode = 'CDE01';
  end if;

  select lower(pf.email) into v_owner_email
    from public.project_members pm join public.profiles pf on pf.id = pm.user_id
   where pm.project_id = p_project_id and pm.membership_role = 'propietario' and pm.status = 'active'
   limit 1;

  -- Una evidencia nueva sustituye a la pendiente anterior.
  update public.project_authorizations set status = 'revocada'
   where project_id = p_project_id and status = 'pendiente';

  insert into public.project_authorizations (
    project_id, evidence_type, professional_id, professional_license, scope, authorized_on,
    submitter_ids, document_id, sender_email, sender_matches, created_by
  ) values (
    p_project_id, p_evidence_type, p_professional_id, nullif(trim(p_license), ''),
    coalesce(p_scope, 'todo'), p_authorized_on,
    internal.authorization_submitters(p_project_id, p_professional_id, p_submitter_ids),
    p_document_id,
    case when p_evidence_type = 'correo' then v_sender end,
    case when p_evidence_type = 'correo' then v_sender = v_owner_email end,
    app.current_user_id()
  ) returning * into v_row;

  perform internal.record_event(p_project_id, 'authorization_evidence', null, p_evidence_type,
    'document', p_document_id, null,
    jsonb_build_object('evidence_type', p_evidence_type, 'sender_matches', v_row.sender_matches), false);
  return v_row;
end;
$$;

-- Revisión Técnica decide sobre la carta o el correo: aprobada, la evidencia queda vigente
-- (la fase la abre submit_workflow_review, como siempre); rechazada, la evidencia también.
create function internal.authorization_on_review() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_auth uuid;
begin
  if new.workflow_stage <> 'autorizacion' or new.decision not in ('aprobado', 'rechazado') then
    return new;
  end if;
  select a.id into v_auth
    from public.project_authorizations a
    join public.document_versions dv on dv.document_id = a.document_id
   where dv.id = new.document_version_id and a.status = 'pendiente'
   order by a.created_at desc limit 1;
  if v_auth is null then
    return new;
  end if;
  if new.decision = 'aprobado' then
    perform internal.apply_authorization(v_auth, false);
  else
    update public.project_authorizations set status = 'rechazada' where id = v_auth;
  end if;
  return new;
end;
$$;
create trigger reviews_authorization after insert on public.reviews
  for each row execute function internal.authorization_on_review();
