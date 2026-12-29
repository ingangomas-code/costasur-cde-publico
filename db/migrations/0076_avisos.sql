-- ==================================================================================
-- 0076 - Avisos que faltaban (pruebas manuales del 22/11/2026, sección C)
--
--   1. Al someter un documento, el departamento que lo revisa recibe aviso (antes solo lo veía en
--      su cola). Si el departamento aún no era miembro del expediente (paisajismo en anteproyecto,
--      Mensura con un levantamiento antes de la obra), se le da acceso: sin eso no podía abrirlo.
--   2. El Directorio de Planificación (Administración General) recibe aviso cuando un expediente
--      espera su decisión, cuando hay un área anexa por decidir y cuando se pide una prórroga.
--   3. Mensura avisa en cada paso: la solicitud llega a Mensura; la programación, el resultado y
--      la autorización para proceder llegan al contratista y a Control de Obras; la escalada, a
--      Control de Obras.
--   4. Todo aviso de un expediente empieza por su código (varios no lo decían).
--   5. El aviso de una revisión dice el expediente, el documento y la etapa en lenguaje llano.
-- ==================================================================================

-- ---------------------------------------------------------------- Ayudas
-- Personal interno de un departamento (por su slug), activo.
create function internal.department_staff(p_slug text)
returns table (user_id uuid)
language sql stable security definer set search_path = public
as $$
  select distinct ur.user_id
    from public.user_roles ur
    join public.departments d on d.id = ur.department_id
    join public.profiles p on p.id = ur.user_id and p.status = 'active'
   where ur.is_active and d.slug = p_slug
     and ur.role_key not in ('propietario', 'arquitecto', 'contratista')
$$;

-- Da acceso al expediente al personal de un departamento (si no lo tenía) y devuelve cuántos son.
create function internal.ensure_department_members(p_project_id uuid, p_slug text)
returns integer
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_count integer;
begin
  insert into public.project_members (project_id, user_id, membership_role, department_id, status, invited_by, approved_by)
  select distinct p_project_id, ur.user_id,
         case when p_slug = 'control_obras' then 'control_obras' else 'revisor' end,
         ur.department_id, 'active', null::uuid, null::uuid
    from public.user_roles ur
    join public.departments d on d.id = ur.department_id
    join public.profiles p on p.id = ur.user_id and p.status = 'active'
   where ur.is_active and d.slug = p_slug
     and ur.role_key not in ('propietario', 'arquitecto', 'contratista')
  on conflict (project_id, user_id, membership_role, department_id) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Aviso a usuarios concretos (sin repetir y nunca a quien hizo la acción).
create function internal.notify_users(p_users uuid[], p_project_id uuid, p_type text, p_title text, p_body text)
returns void
language sql security definer set search_path = public, app
as $$
  insert into public.notifications (user_id, project_id, notification_type, title, body)
  select distinct u, p_project_id, p_type, p_title, p_body
    from unnest(p_users) u
   where u is distinct from app.current_user_id()
$$;

-- Aviso al Directorio de Planificación (Administración General).
create function internal.notify_directorio(p_project_id uuid, p_type text, p_title text, p_body text)
returns void
language sql security definer set search_path = public, app, internal
as $$
  select internal.notify_users(
    array(select ur.user_id from public.user_roles ur
            join public.profiles p on p.id = ur.user_id and p.status = 'active'
           where ur.is_active and ur.role_key = 'admin_general'),
    p_project_id, p_type, p_title, p_body)
$$;

-- ---------------------------------------------------------------- 4. Código del expediente
create function internal.notifications_project_code()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_code text;
begin
  if new.project_id is not null then
    select project_code into v_code from public.projects where id = new.project_id;
    if v_code is not null and position(v_code in new.body) = 0 and position(v_code in new.title) = 0 then
      new.body := v_code || ': ' || new.body;
    end if;
  end if;
  return new;
end;
$$;

create trigger notifications_project_code before insert on public.notifications
  for each row execute function internal.notifications_project_code();

-- ---------------------------------------------------------------- 1. Documento sometido
create function internal.document_submitted_notify()
returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_doc public.documents;
  v_slug text;
  v_dept text;
  v_code text;
begin
  if new.submitted_at is null or (tg_op = 'UPDATE' and old.submitted_at is not null) then
    return new;
  end if;
  select * into v_doc from public.documents where id = new.document_id;
  v_slug := internal.review_department(v_doc.category);
  if v_slug is null then
    return new;
  end if;
  perform internal.ensure_department_members(v_doc.project_id, v_slug);
  select name into v_dept from public.departments where slug = v_slug;
  select project_code into v_code from public.projects where id = v_doc.project_id;
  perform internal.notify_users(
    array(select user_id from internal.department_staff(v_slug)),
    v_doc.project_id, 'document_submitted',
    format('Documento por revisar · %s', v_dept),
    format('%s: «%s» (v%s) espera la revisión de %s. Plazo: %s días hábiles.',
           v_code, v_doc.title, new.version_number, v_dept,
           internal.work_limit('revision_documental')));
  return new;
end;
$$;

create trigger document_versions_submitted_notify
  after insert or update of submitted_at on public.document_versions
  for each row execute function internal.document_submitted_notify();

-- ---------------------------------------------------------------- 5. Revisión en lenguaje llano
create or replace function internal.reviews_notify()
returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_label text := case new.decision
    when 'aprobado' then 'aprobada'
    when 'rechazado' then 'rechazada'
    when 'devuelto' then 'devuelta para corrección'
    when 'comentado' then 'comentada'
    else 'pendiente'
  end;
  v_code text;
  v_doc text;
begin
  select project_code into v_code from public.projects where id = new.project_id;
  select d.title into v_doc
    from public.document_versions v join public.documents d on d.id = v.document_id
   where v.id = new.document_version_id;
  insert into public.notifications (user_id, project_id, notification_type, title, body)
  select distinct pm.user_id, new.project_id, 'review_decision', 'Actualización de revisión documental',
         format('%s: «%s» fue %s (%s).', v_code, coalesce(v_doc, 'un documento'), v_label,
                case new.workflow_stage when 'autorizacion' then 'autorización'
                  else replace(internal.phase_label(new.workflow_stage), '_', ' ') end)
  from public.project_members pm
  where pm.project_id = new.project_id
    and pm.status = 'active'
    and pm.membership_role <> 'propietario'
    and pm.user_id <> new.reviewer_id;
  return new;
end;
$$;

-- ---------------------------------------------------------------- 2. Directorio
create function internal.projects_directorio_notify()
returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
begin
  if new.phase = 'directorio' and old.phase is distinct from new.phase then
    perform internal.notify_directorio(new.id, 'board_directorio', 'Expediente para el Directorio',
      format('%s: el Comité de Diseño emitió su recomendación; espera la decisión del Directorio.', new.project_code));
  end if;
  return new;
end;
$$;

create trigger projects_directorio_notify after update of phase on public.projects
  for each row execute function internal.projects_directorio_notify();

create function internal.boundary_annex_notify()
returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
begin
  if new.status = 'evaluacion_anexa' and old.status is distinct from new.status then
    perform internal.notify_directorio(new.project_id, 'boundary_annex', 'Área anexa por decidir',
      format('%s: Arquitectura pasó al Directorio una intervención fuera del límite del título. %s',
             (select project_code from public.projects where id = new.project_id),
             coalesce(new.evaluation_note, '')));
  end if;
  return new;
end;
$$;

create trigger boundary_validations_annex_notify after update of status on public.boundary_validations
  for each row execute function internal.boundary_annex_notify();

create function internal.license_extension_notify()
returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
begin
  perform internal.notify_directorio(new.project_id, 'license_extension', 'Prórroga por decidir',
    format('%s: se pidió prórroga de la licencia hasta el %s. Motivo: %s',
           (select project_code from public.projects where id = new.project_id),
           to_char(new.requested_until, 'DD/MM/YYYY'), new.reason));
  return new;
end;
$$;

create trigger license_extensions_notify after insert on public.license_extensions
  for each row execute function internal.license_extension_notify();

-- ---------------------------------------------------------------- 3. Mensura
create function internal.survey_requests_notify()
returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_code text;
  v_point text;
  v_field uuid[];
begin
  select project_code into v_code from public.projects where id = new.project_id;
  select name into v_point from internal.survey_points(new.project_id) where checkpoint_key = new.checkpoint_key;
  v_point := coalesce(v_point, replace(new.checkpoint_key, '_', ' '));
  -- Contratista y Control de Obras del expediente.
  v_field := array(select pm.user_id from public.project_members pm
                    where pm.project_id = new.project_id and pm.status = 'active'
                      and pm.membership_role in ('contratista', 'control_obras'));

  if tg_op = 'INSERT' then
    perform internal.ensure_department_members(new.project_id, 'mensura');
    perform internal.notify_users(array(select user_id from internal.department_staff('mensura')),
      new.project_id, 'survey', 'Solicitud de inspección de Mensura',
      format('%s: %s pedida para el %s. Responder antes del %s.', v_code, v_point,
             to_char(new.requested_for, 'DD/MM/YYYY'), to_char(new.response_due, 'DD/MM/YYYY')));
    return new;
  end if;

  if new.status = 'programada' and old.status is distinct from 'programada' then
    perform internal.notify_users(v_field, new.project_id, 'survey', 'Inspección de Mensura programada',
      format('%s: %s el %s. Tenga la obra limpia y accesible.', v_code, v_point,
             to_char(new.scheduled_on, 'DD/MM/YYYY')));
  end if;
  if new.result is not null and old.result is null then
    perform internal.notify_users(v_field, new.project_id, 'survey',
      case when new.result = 'no_conforme' then 'Mensura: inspección no conforme'
           else 'Mensura: inspección verificada' end,
      format('%s: %s %s.%s', v_code, v_point,
             case when new.result = 'no_conforme' then 'no conforme; corrija y vuelva a solicitarla'
                  else 'verificada' end,
             coalesce(' ' || nullif(btrim(new.findings), ''), '')));
  end if;
  if new.escalated_at is not null and old.escalated_at is null then
    perform internal.notify_users(
      array(select pm.user_id from public.project_members pm
             where pm.project_id = new.project_id and pm.status = 'active'
               and pm.membership_role = 'control_obras'),
      new.project_id, 'survey', 'Mensura sin confirmar: escalada',
      format('%s: el contratista pide autorización para proceder con %s sin la inspección.', v_code, v_point));
  end if;
  if new.proceed_at is not null and old.proceed_at is null then
    perform internal.notify_users(v_field, new.project_id, 'survey', 'Autorización para proceder',
      format('%s: Control de Obras autorizó proceder con %s sin la inspección de Mensura.', v_code, v_point));
  end if;
  return new;
end;
$$;

create trigger survey_requests_notify after insert or update on public.survey_requests
  for each row execute function internal.survey_requests_notify();

revoke all on function internal.department_staff(text) from public;
revoke all on function internal.ensure_department_members(uuid, text) from public;
revoke all on function internal.notify_users(uuid[], uuid, text, text, text) from public;
revoke all on function internal.notify_directorio(uuid, text, text, text) from public;
