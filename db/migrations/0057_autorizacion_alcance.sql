-- =============================================================================
-- 0057 · Autorización del propietario: el alcance cuenta (revisión de lógica de R2.1)
--
-- * El alcance deja de ser solo informativo: el profesional autorizado solo sube y somete
--   los paquetes que su alcance cubre (anteproyecto · técnicos · registro · todo). El
--   propietario no tiene límite. Sin autorización tipificada (expedientes anteriores a 0056)
--   no cambia nada.
-- * El alcance tiene que existir en la vía del trámite (paneles no tiene anteproyecto).
-- * El propietario puede cambiar la autorización después (otro profesional, más alcance):
--   la nueva sustituye a la vigente sin mover la fase. Sin esto, un alcance corto dejaría el
--   expediente sin nadie que pueda someter.
-- * Al confirmar en el CDE, la carta o el correo que esperaban a Revisión Técnica se
--   archivan: ya no son trabajo pendiente de nadie (supervisión, cola A3).
-- * submitter_ids sigue a la marca can_submit (el panel «Tramitador» también la cambia).
-- =============================================================================

-- Alcances posibles en cada vía del trámite.
create function internal.scope_fits_track(p_scope text, p_track text) returns boolean
language sql immutable parallel safe
as $$
  select p_scope = 'todo'
      or (p_track = 'mayor' and p_scope in ('anteproyecto', 'tecnicos'))
      or (p_track = 'paneles' and p_scope = 'tecnicos')
      or (p_track = 'registro' and p_scope = 'registro')
$$;

create function internal.check_authorization_scope() returns trigger
language plpgsql security definer set search_path = public, internal
as $$
begin
  if not internal.scope_fits_track(
       new.scope, (select procedure_track from public.projects where id = new.project_id)) then
    raise exception 'El alcance no corresponde a la vía del trámite' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger project_authorizations_scope before insert on public.project_authorizations
  for each row execute function internal.check_authorization_scope();

-- ¿La autorización vigente cubre la fase actual? Sin autorización tipificada, sí.
create function internal.authorization_covers(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select coalesce((
    select a.scope = 'todo'
        or (a.scope = 'anteproyecto' and pr.phase = 'anteproyecto')
        or (a.scope = 'tecnicos' and pr.phase = 'planos_tecnicos')
        or (a.scope = 'registro' and pr.phase in ('inicio_obra', 'obra_activa'))
    from public.project_authorizations a
    join public.projects pr on pr.id = a.project_id
    where a.project_id = p_project_id and a.status = 'vigente'
  ), true)
$$;

-- Tramitador: el propietario siempre; los demás, dentro del alcance de la autorización.
create or replace function app.is_project_submitter(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, app, internal
as $$
  select exists (
    select 1 from public.project_members pm
    where pm.project_id = p_project_id
      and pm.user_id = app.current_user_id()
      and pm.can_submit
      and pm.status = 'active'
      and (pm.membership_role = 'propietario' or internal.authorization_covers(p_project_id))
  )
$$;

-- Confirmación del propietario: en autorización inicial abre la fase siguiente; después,
-- cambia la autorización vigente (otro profesional, otro alcance o tramitadores).
create or replace function app.confirm_owner_authorization(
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
  v_initial boolean;
  v_archived integer;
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
  if v_project.phase in ('cierre', 'archivo') then
    raise exception 'El expediente está cerrado' using errcode = 'CDE01';
  end if;
  if not internal.authorizable_professional(p_project_id, p_professional_id) then
    raise exception 'El profesional debe ser el arquitecto o el contratista del expediente' using errcode = 'CDE01';
  end if;
  v_initial := v_project.phase = 'autorizacion_inicial';

  -- La vigente y la pendiente quedan sustituidas por la nueva.
  update public.project_authorizations set status = 'revocada'
   where project_id = p_project_id and status in ('vigente', 'pendiente');

  insert into public.project_authorizations (
    project_id, evidence_type, professional_id, professional_license, scope, submitter_ids, created_by
  ) values (
    p_project_id, 'cde', p_professional_id, nullif(trim(p_license), ''), coalesce(p_scope, 'todo'),
    internal.authorization_submitters(p_project_id, p_professional_id, p_submitter_ids),
    app.current_user_id()
  ) returning id into v_id;

  if v_initial then
    -- La carta o el correo que esperaban a Revisión Técnica ya no se revisan: se archivan.
    update public.document_versions dv set cde_state = 'archive'
      from public.documents d
     where d.id = dv.document_id and dv.id = d.current_version_id
       and d.project_id = p_project_id and d.category = 'autorizacion'
       and d.cde_state in ('wip', 'shared');
    update public.documents set cde_state = 'archive'
     where project_id = p_project_id and category = 'autorizacion' and cde_state in ('wip', 'shared');
    get diagnostics v_archived = row_count;
    if v_archived > 0 then
      perform internal.record_event(p_project_id, 'authorization_letter_archived', null, 'archive',
        'project', p_project_id, 'Sustituida por la confirmación del propietario en el CDE.',
        jsonb_build_object('documents', v_archived), true);
    end if;
  end if;

  return internal.apply_authorization(v_id, v_initial);
end;
$$;

-- submitter_ids de la autorización vigente sigue a la marca can_submit de los miembros.
create function internal.sync_authorization_submitters() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.can_submit is distinct from old.can_submit then
    update public.project_authorizations a
       set submitter_ids = coalesce((
             select array_agg(pm.user_id order by pm.created_at, pm.id)
             from public.project_members pm
             where pm.project_id = new.project_id and pm.can_submit and pm.status <> 'revoked'), '{}')
     where a.project_id = new.project_id and a.status = 'vigente';
  end if;
  return new;
end;
$$;
create trigger project_members_sync_authorization after update of can_submit on public.project_members
  for each row execute function internal.sync_authorization_submitters();
