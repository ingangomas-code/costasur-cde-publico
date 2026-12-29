-- ==================================================================================
-- 0066 - Vigencia de la licencia, prórroga y cambio de estatus solar → villa (R3.3)
--
-- * Vigencia: la licencia de obra vigente con los días que le quedan. Una revisión diaria
--   (app.run_daily_checks, idempotente) marca las vencidas y avisa a 60, 30 y 15 días
--   (kb → calendario) al propietario, al contratista y a Control de Obras.
-- * Prórroga: el contratista o el propietario la piden ANTES del vencimiento, con un cronograma
--   nuevo. La decide el Directorio de Planificación (01.05; Administración General, D1).
-- * Solar → villa (I8): 12 meses desde el inicio sin prórroga, o 5 años desde la compra sin
--   construir. El CDE PROPONE a Control de Obras; una persona acepta o descarta. Nunca cambia
--   solo.
-- ==================================================================================

-- Fecha de compra del activo (para el disparador de 5 años de los Convenios §6.1).
alter table public.properties add column acquired_on date;

-- Licencia de obra vigente del expediente (la última emitida de inicio o de construcción).
create function internal.current_license(p_project_id uuid) returns public.licenses
language sql stable security definer set search_path = public
as $$
  select l.* from public.licenses l
  where l.project_id = p_project_id and l.license_type in ('inicio_obra', 'construccion')
    and l.status <> 'draft'
  order by l.issued_at desc nulls last, l.created_at desc, l.id desc
  limit 1
$$;

create function internal.alert_thresholds() returns integer[]
language sql stable security definer set search_path = kb
as $$
  select coalesce((select array_agg(x::integer order by x::integer desc)
                     from kb.settings s, jsonb_array_elements_text(s.value -> 'alertas_vencimiento_dias') x
                    where s.key = 'calendario'), array[60, 30, 15])
$$;

-- Avisos ya enviados por licencia y umbral (la revisión diaria no repite).
create table public.license_alerts (
  license_id uuid not null references public.licenses (id) on delete cascade,
  threshold_days integer not null check (threshold_days > 0),
  sent_at timestamptz not null default now(),
  primary key (license_id, threshold_days)
);
alter table public.license_alerts enable row level security;
create policy license_alerts_read on public.license_alerts for select to cde_app
  using (exists (select 1 from public.licenses l where l.id = license_id and app.can_access_project(l.project_id)));
grant select on public.license_alerts to cde_app;

create table public.license_extensions (
  id uuid primary key default gen_random_uuid(),
  license_id uuid not null references public.licenses (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  requested_by uuid references public.profiles (id) on delete set null,
  requested_at timestamptz not null default now(),
  previous_until date not null,
  requested_until date not null,
  reason text not null check (char_length(btrim(reason)) between 10 and 2000),
  schedule_document_id uuid references public.documents (id) on delete set null,
  status text not null default 'pendiente' check (status in ('pendiente', 'aprobada', 'rechazada')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  decision_note text check (char_length(decision_note) <= 1000),
  created_at timestamptz not null default now(),
  constraint license_extensions_after check (requested_until > previous_until)
);
create unique index license_extensions_pending_idx on public.license_extensions (license_id)
  where status = 'pendiente';
create index license_extensions_project_idx on public.license_extensions (project_id, created_at desc, id desc);
create index license_extensions_requested_by_idx on public.license_extensions (requested_by);
create index license_extensions_schedule_idx on public.license_extensions (schedule_document_id);
create index license_extensions_decided_by_idx on public.license_extensions (decided_by);
alter table public.license_extensions enable row level security;
create policy license_extensions_read on public.license_extensions for select to cde_app
  using (app.can_access_project(project_id));
grant select on public.license_extensions to cde_app;

create table public.status_proposals (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  -- 12_meses: obra iniciada hace 12 meses sin prórroga. 5_anios: comprado hace 5 años sin construir.
  trigger_kind text not null check (trigger_kind in ('12_meses', '5_anios')),
  detail text not null,
  detected_at timestamptz not null default now(),
  status text not null default 'propuesta' check (status in ('propuesta', 'aceptada', 'descartada')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  decision_note text check (char_length(decision_note) <= 1000)
);
-- Un disparador se propone una sola vez por activo (y por expediente en el de 12 meses).
create unique index status_proposals_once_idx
  on public.status_proposals (property_id, trigger_kind, coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index status_proposals_project_idx on public.status_proposals (project_id);
create index status_proposals_status_idx on public.status_proposals (status, detected_at desc, id desc);
create index status_proposals_decided_by_idx on public.status_proposals (decided_by);
alter table public.status_proposals enable row level security;
create policy status_proposals_read on public.status_proposals for select to cde_app
  using (app.is_admin() or app.can_govern() or app.has_role('control_obras'));
grant select on public.status_proposals to cde_app;

-- Avisos a quienes participan del expediente.
create function internal.notify_project(
  p_project_id uuid, p_roles text[], p_type text, p_title text, p_body text
) returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_count integer;
begin
  insert into public.notifications (user_id, project_id, notification_type, title, body)
  select distinct pm.user_id, p_project_id, p_type, p_title, p_body
  from public.project_members pm
  where pm.project_id = p_project_id and pm.status = 'active' and pm.membership_role = any (p_roles);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ----------------------------------------------------------------------------------
-- Revisión diaria: vencimientos, avisos y propuestas de estatus. Idempotente; la llama la
-- API al arrancar y cada pocas horas (no necesita sesión).
-- ----------------------------------------------------------------------------------
create function app.run_daily_checks() returns jsonb
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_expired integer := 0;
  v_alerts integer := 0;
  v_proposals integer := 0;
  v_row record;
  v_threshold integer;
  v_months integer := coalesce(internal.registration_setting(array['vigencia_meses'])::integer, 12);
  v_years integer := coalesce(internal.registration_setting(array['anios_solar_a_villa'])::integer, 5);
  v_id uuid;
begin
  -- 1. Licencias emitidas que pasaron su fecha: vencidas (el trigger avisa del cambio).
  for v_row in
    update public.licenses set status = 'expired'
     where status = 'issued' and expires_at < current_date
    returning id, project_id, license_number
  loop
    v_expired := v_expired + 1;
    perform internal.record_event(v_row.project_id, 'license_expired', 'issued', 'expired', 'license',
      v_row.id, v_row.license_number, '{}'::jsonb, true);
  end loop;

  -- 2. Avisos a 60, 30 y 15 días: un solo aviso con el umbral más cercano alcanzado.
  for v_row in
    select l.id, l.project_id, l.license_number, l.expires_at, (l.expires_at - current_date) as days_left,
           pr.project_code
    from public.licenses l join public.projects pr on pr.id = l.project_id
    where l.status = 'issued' and l.expires_at >= current_date
      and l.license_type in ('inicio_obra', 'construccion')
  loop
    select min(t) into v_threshold
    from unnest(internal.alert_thresholds()) t
    where v_row.days_left <= t
      and not exists (select 1 from public.license_alerts a where a.license_id = v_row.id and a.threshold_days = t);
    continue when v_threshold is null;
    insert into public.license_alerts (license_id, threshold_days)
    select v_row.id, t from unnest(internal.alert_thresholds()) t where v_row.days_left <= t
    on conflict do nothing;
    v_alerts := v_alerts + 1;
    perform internal.notify_project(v_row.project_id, array['propietario', 'contratista', 'control_obras'],
      'license_expiring',
      format('La licencia vence en %s días', v_row.days_left),
      format('La licencia %s del expediente %s vence el %s. Si la obra no termina a tiempo, solicite la prórroga antes del vencimiento con un cronograma nuevo.',
        v_row.license_number, v_row.project_code, to_char(v_row.expires_at, 'DD/MM/YYYY')));
  end loop;

  -- 3a. Solar → villa: obra iniciada hace 12 meses sin prórroga aprobada.
  for v_row in
    select pr.id as project_id, pr.property_id, pr.project_code, pr.start_date
    from public.projects pr join public.properties p on p.id = pr.property_id
    where pr.phase = 'obra_activa' and p.build_status = 'solar'
      and pr.start_date <= current_date - make_interval(months => v_months)
      and not exists (select 1 from public.license_extensions e
                      where e.project_id = pr.id and e.status = 'aprobada')
  loop
    insert into public.status_proposals (property_id, project_id, trigger_kind, detail)
    values (v_row.property_id, v_row.project_id, '12_meses',
      format('Obra %s iniciada el %s: %s meses sin terminar y sin prórroga (Manual §2.5).',
        v_row.project_code, to_char(v_row.start_date, 'DD/MM/YYYY'), v_months))
    on conflict do nothing
    returning id into v_id;
    if v_id is not null then
      v_proposals := v_proposals + 1;
      perform internal.notify_project(v_row.project_id, array['control_obras'], 'status_proposal',
        'Propuesta de cambio de estatus a villa',
        format('El expediente %s cumplió %s meses de obra sin prórroga. Revise la propuesta de estatus.',
          v_row.project_code, v_months));
    end if;
  end loop;

  -- 3b. Solar → villa: comprado hace 5 años y sin construir.
  for v_row in
    select p.id as property_id, p.property_code, p.acquired_on,
           (select pr.id from public.projects pr where pr.property_id = p.id and pr.phase <> 'archivo'
             order by pr.created_at desc, pr.id desc limit 1) as project_id
    from public.properties p
    where p.build_status = 'solar' and p.acquired_on <= current_date - make_interval(years => v_years)
  loop
    insert into public.status_proposals (property_id, project_id, trigger_kind, detail)
    values (v_row.property_id, null, '5_anios',
      format('%s comprado el %s: %s años sin construir (Convenios §6.1).',
        v_row.property_code, to_char(v_row.acquired_on, 'DD/MM/YYYY'), v_years))
    on conflict do nothing
    returning id into v_id;
    if v_id is not null then
      v_proposals := v_proposals + 1;
      if v_row.project_id is not null then
        perform internal.notify_project(v_row.project_id, array['control_obras'], 'status_proposal',
          'Propuesta de cambio de estatus a villa',
          format('%s cumplió %s años desde la compra sin construir. Revise la propuesta de estatus.',
            v_row.property_code, v_years));
      end if;
    end if;
  end loop;

  return jsonb_build_object('expired', v_expired, 'alerts', v_alerts, 'proposals', v_proposals);
end;
$$;

-- ----------------------------------------------------------------------------------
-- Prórroga de la licencia
-- ----------------------------------------------------------------------------------
create function app.request_license_extension(
  p_project_id uuid, p_until date, p_reason text, p_schedule_document_id uuid
) returns public.license_extensions
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_license public.licenses;
  v_row public.license_extensions;
  v_max integer := coalesce(internal.registration_setting(array['prorroga_max_meses'])::integer, 12);
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.has_project_role(p_project_id, 'contratista') or app.has_project_role(p_project_id, 'propietario')
          or app.is_property_owner((select property_id from public.projects where id = p_project_id))) then
    raise exception 'La prórroga la piden el contratista o el propietario' using errcode = '42501';
  end if;
  if app.project_phase(p_project_id) <> 'obra_activa' then
    raise exception 'La prórroga se pide con la obra activa' using errcode = 'CDE01';
  end if;
  v_license := internal.current_license(p_project_id);
  if v_license.id is null or v_license.status <> 'issued' or v_license.expires_at is null
     or v_license.expires_at < current_date then
    raise exception 'La prórroga se pide antes del vencimiento de una licencia vigente' using errcode = 'CDE01';
  end if;
  if exists (select 1 from public.license_extensions e where e.license_id = v_license.id and e.status = 'pendiente') then
    raise exception 'Ya hay una prórroga pendiente de decisión' using errcode = 'CDE01';
  end if;
  if p_until is null or p_until <= v_license.expires_at then
    raise exception 'La nueva fecha debe ser posterior al vencimiento actual' using errcode = 'CDE01';
  end if;
  if p_until > (v_license.expires_at + make_interval(months => v_max))::date then
    raise exception 'La prórroga no puede superar % meses', v_max using errcode = 'CDE01';
  end if;
  if nullif(btrim(p_reason), '') is null or char_length(btrim(p_reason)) < 10 then
    raise exception 'Justifique la prórroga' using errcode = 'CDE01';
  end if;
  if p_schedule_document_id is null or not exists (
       select 1 from public.documents d
       where d.id = p_schedule_document_id and d.project_id = p_project_id
         and d.category = 'cronograma' and d.cde_state <> 'archive'
         and d.updated_at >= v_license.issued_at) then
    raise exception 'Suba el cronograma nuevo de la obra antes de pedir la prórroga' using errcode = 'CDE01';
  end if;

  insert into public.license_extensions (license_id, project_id, requested_by, previous_until,
                                         requested_until, reason, schedule_document_id)
  values (v_license.id, p_project_id, app.current_user_id(), v_license.expires_at, p_until,
          btrim(p_reason), p_schedule_document_id)
  returning * into v_row;
  perform internal.record_event(p_project_id, 'license_extension_requested', null, 'pendiente',
    'license_extension', v_row.id, btrim(p_reason),
    jsonb_build_object('until', p_until, 'license', v_license.license_number), true);
  return v_row;
end;
$$;

-- El Directorio de Planificación (Administración General, D1) aprueba o rechaza.
create function app.decide_license_extension(p_extension_id uuid, p_approve boolean, p_note text)
returns public.license_extensions
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.license_extensions;
  v_license public.licenses;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.license_extensions where id = p_extension_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La prórroga no existe' using errcode = 'CDE04';
  end if;
  if not app.is_admin() then
    raise exception 'La prórroga la decide el Directorio de Planificación' using errcode = '42501';
  end if;
  if v_row.status <> 'pendiente' then
    raise exception 'La prórroga ya fue decidida' using errcode = 'CDE01';
  end if;
  if not coalesce(p_approve, false) and nullif(btrim(p_note), '') is null then
    raise exception 'Indique el motivo del rechazo' using errcode = 'CDE01';
  end if;

  update public.license_extensions
     set status = case when p_approve then 'aprobada' else 'rechazada' end,
         decided_by = app.current_user_id(), decided_at = now(), decision_note = nullif(btrim(p_note), '')
   where id = p_extension_id
  returning * into v_row;

  if p_approve then
    -- Nueva fecha; si venció mientras se decidía, vuelve a estar vigente. Los avisos se reinician.
    update public.licenses set expires_at = v_row.requested_until, status = 'issued'
     where id = v_row.license_id
    returning * into v_license;
    delete from public.license_alerts where license_id = v_row.license_id;
    -- Con prórroga ya no aplica el disparador de 12 meses.
    update public.status_proposals
       set status = 'descartada', decided_at = now(), decided_by = app.current_user_id(),
           decision_note = 'Prórroga aprobada por el Directorio'
     where project_id = v_row.project_id and trigger_kind = '12_meses' and status = 'propuesta';
  end if;
  perform internal.record_event(v_row.project_id, 'license_extension_decided', 'pendiente', v_row.status,
    'license_extension', v_row.id, nullif(btrim(p_note), ''),
    jsonb_build_object('until', v_row.requested_until), true);
  perform internal.notify_project(v_row.project_id, array['propietario', 'contratista', 'control_obras'],
    'license_extension',
    case when p_approve then 'Prórroga aprobada' else 'Prórroga rechazada' end,
    case when p_approve
      then format('La licencia queda vigente hasta el %s.', to_char(v_row.requested_until, 'DD/MM/YYYY'))
      else format('El Directorio rechazó la prórroga: %s', btrim(p_note)) end);
  return v_row;
end;
$$;

-- Vigencia y prórrogas del expediente para la UI.
create function app.license_status(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_license public.licenses;
  v_max integer := coalesce(internal.registration_setting(array['prorroga_max_meses'])::integer, 12);
  v_status text;
begin
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  v_license := internal.current_license(p_project_id);
  v_status := case when v_license.status = 'issued' and v_license.expires_at < current_date then 'expired'
                   else v_license.status end;
  return jsonb_build_object(
    'license', case when v_license.id is null then null else jsonb_build_object(
      'id', v_license.id, 'license_type', v_license.license_type,
      'license_number', v_license.license_number, 'status', v_status,
      'issued_at', v_license.issued_at, 'expires_at', v_license.expires_at,
      'days_left', v_license.expires_at - current_date) end,
    'thresholds', to_jsonb(internal.alert_thresholds()),
    'max_extension_months', v_max,
    'max_until', case when v_license.expires_at is null then null
                      else (v_license.expires_at + make_interval(months => v_max))::date end,
    'extensions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'requested_at', e.requested_at, 'previous_until', e.previous_until,
        'requested_until', e.requested_until, 'reason', e.reason, 'status', e.status,
        'decided_at', e.decided_at, 'decision_note', e.decision_note,
        'schedule_document_id', e.schedule_document_id) order by e.created_at desc, e.id desc)
      from public.license_extensions e where e.project_id = p_project_id), '[]'::jsonb)
  );
end;
$$;

-- ----------------------------------------------------------------------------------
-- Propuestas de estatus solar → villa (Control de Obras decide)
-- ----------------------------------------------------------------------------------
create function app.decide_status_proposal(p_proposal_id uuid, p_accept boolean, p_note text)
returns public.status_proposals
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.status_proposals;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.can_govern() or app.has_role('control_obras')) then
    raise exception 'Las propuestas de estatus las decide Control de Obras' using errcode = '42501';
  end if;
  select * into v_row from public.status_proposals where id = p_proposal_id for update;
  if v_row.id is null then
    raise exception 'La propuesta no existe' using errcode = 'CDE04';
  end if;
  if v_row.status <> 'propuesta' then
    raise exception 'La propuesta ya fue decidida' using errcode = 'CDE01';
  end if;
  if not coalesce(p_accept, false) and nullif(btrim(p_note), '') is null then
    raise exception 'Indique por qué se descarta' using errcode = 'CDE01';
  end if;
  -- Aceptar cambia el estatus con el mismo acto auditado de siempre (si sigue siendo solar).
  if p_accept and (select build_status from public.properties where id = v_row.property_id) = 'solar' then
    perform app.set_property_build_status(v_row.property_id, 'villa',
      coalesce(nullif(btrim(p_note), ''), v_row.detail));
  end if;
  update public.status_proposals
     set status = case when p_accept then 'aceptada' else 'descartada' end,
         decided_by = app.current_user_id(), decided_at = now(), decision_note = nullif(btrim(p_note), '')
   where id = p_proposal_id
  returning * into v_row;
  if v_row.project_id is not null then
    perform internal.record_event(v_row.project_id, 'status_proposal_decided', 'propuesta', v_row.status,
      'status_proposal', v_row.id, nullif(btrim(p_note), ''),
      jsonb_build_object('trigger', v_row.trigger_kind), v_row.status = 'aceptada');
  end if;
  return v_row;
end;
$$;

-- Bandeja de propuestas (sin datos del propietario).
create function app.status_proposal_list(p_include_decided boolean default false)
returns table (
  id uuid, property_id uuid, property_code text, sector text, project_id uuid, project_code text,
  trigger_kind text, detail text, detected_at timestamptz, status text, decided_at timestamptz,
  decision_note text
)
language sql stable security definer set search_path = public, app
as $$
  select sp.id, sp.property_id, p.property_code, p.sector, sp.project_id, pr.project_code,
         sp.trigger_kind, sp.detail, sp.detected_at, sp.status, sp.decided_at, sp.decision_note
  from public.status_proposals sp
  join public.properties p on p.id = sp.property_id
  left join public.projects pr on pr.id = sp.project_id
  where (app.is_admin() or app.can_govern() or app.has_role('control_obras'))
    and (p_include_decided or sp.status = 'propuesta')
  order by (sp.status = 'propuesta') desc, sp.detected_at desc, sp.id desc
$$;

revoke all on function app.run_daily_checks() from public;
revoke all on function app.request_license_extension(uuid, date, text, uuid) from public;
revoke all on function app.decide_license_extension(uuid, boolean, text) from public;
revoke all on function app.license_status(uuid) from public;
revoke all on function app.decide_status_proposal(uuid, boolean, text) from public;
revoke all on function app.status_proposal_list(boolean) from public;
grant execute on function app.run_daily_checks() to cde_app;
grant execute on function app.request_license_extension(uuid, date, text, uuid) to cde_app;
grant execute on function app.decide_license_extension(uuid, boolean, text) to cde_app;
grant execute on function app.license_status(uuid) to cde_app;
grant execute on function app.decide_status_proposal(uuid, boolean, text) to cde_app;
grant execute on function app.status_proposal_list(boolean) to cde_app;
