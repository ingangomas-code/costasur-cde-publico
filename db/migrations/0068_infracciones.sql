-- ==================================================================================
-- 0068 - Catálogo de las 38 infracciones en las sanciones (R3.5, ADR 0011)
--
-- Control de Obras registra la sanción eligiendo la infracción del catálogo (kb.infractions,
-- Manual 2026 §9). La BD calcula:
--   * el monto de REFERENCIA (fijo, por semana o por m²), ×2 si la misma infracción ya se
--     sancionó en el expediente (reincidencia);
--   * el plazo de 5 días hábiles para saldarla;
--   * el estado: pendiente → saldada, o «cargada a la cuenta de servicios» si vence el plazo
--     (lo marca la revisión diaria y avisa al propietario, que la asume según el 01.05).
-- El CDE no cobra ni lleva saldos (G8): los montos son referencia y el pago se registra.
-- Notas del CDE en el catálogo: I2 horario sin sábados, I3 abandono por semana (provisional),
-- I4 paneles a 10 cm, I5 verja del Manual 2026.
-- ==================================================================================

alter table kb.infractions add column cde_note text;

-- Sin clave foránea a kb.infractions: el catálogo se recarga entero (npm run db:kb). El código
-- lo validan las funciones app.* que escriben (no hay escritura directa).
alter table public.project_enforcement_actions
  add column infraction_code text,
  add column quantity numeric(10, 2) check (quantity is null or quantity > 0),
  add column occurrence integer check (occurrence is null or occurrence >= 1),
  add column reference_amount_usd numeric(12, 2),
  add column payment_due date,
  add column settlement text check (settlement in ('pendiente', 'saldada', 'cargada_cuenta')),
  add column settled_at timestamptz,
  add column settled_by uuid references public.profiles (id) on delete set null,
  add column settlement_note text check (char_length(settlement_note) <= 1000);
create index enforcement_infraction_idx on public.project_enforcement_actions (project_id, infraction_code);
create index enforcement_settled_by_idx on public.project_enforcement_actions (settled_by);
create index enforcement_settlement_idx on public.project_enforcement_actions (settlement, payment_due);

create function internal.infraction_rule(p_key text) returns text
language sql stable security definer set search_path = kb
as $$ select value ->> p_key from kb.settings where key = 'infracciones' $$;

-- Registra una sanción del catálogo, ya emitida, con su monto de referencia y su plazo.
create function app.issue_infraction(
  p_project_id uuid,
  p_code text,
  p_recipient_id uuid,
  p_quantity numeric,
  p_note text,
  p_activity_id uuid default null
) returns public.project_enforcement_actions
language plpgsql security definer set search_path = public, app, internal, kb
as $$
declare
  v_uid uuid := app.current_user_id();
  v_infraction kb.infractions;
  v_quantity numeric := coalesce(p_quantity, 1);
  v_previous integer;
  v_factor numeric := coalesce(internal.infraction_rule('reincidencia_factor')::numeric, 2);
  v_days integer := coalesce(internal.infraction_rule('plazo_pago_dias_habiles')::integer, 5);
  v_amount numeric;
  v_action public.project_enforcement_actions;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(p_project_id) then
    raise exception 'Solo Control de Obras del expediente registra sanciones' using errcode = '42501';
  end if;
  select * into v_infraction from kb.infractions where code = p_code;
  if v_infraction.code is null then
    raise exception 'La infracción % no está en el catálogo', p_code using errcode = '22023';
  end if;
  if v_infraction.unit = 'fijo' then
    v_quantity := 1;
  elsif p_quantity is null or p_quantity <= 0 then
    raise exception 'Indique % de la infracción',
      case v_infraction.unit when 'por_semana' then 'las semanas' else 'los m²' end using errcode = 'CDE01';
  elsif v_infraction.unit = 'por_semana' and p_quantity <> trunc(p_quantity) then
    raise exception 'Las semanas son un número entero' using errcode = 'CDE01';
  end if;
  if p_recipient_id = v_uid or not exists (
    select 1 from public.project_members pm
    where pm.project_id = p_project_id and pm.user_id = p_recipient_id and pm.status = 'active'
      and pm.membership_role in ('arquitecto', 'contratista')
  ) then
    raise exception 'El destinatario debe ser el arquitecto o el contratista activo del expediente' using errcode = 'CDE01';
  end if;
  if p_activity_id is not null and not exists (
    select 1 from public.calendar_activities ca where ca.id = p_activity_id and ca.project_id = p_project_id
  ) then
    raise exception 'La actividad no pertenece al expediente' using errcode = 'CDE01';
  end if;

  -- Reincidencia: la misma infracción ya sancionada en el expediente (no anulada).
  select count(*) into v_previous from public.project_enforcement_actions e
   where e.project_id = p_project_id and e.infraction_code = p_code and e.status <> 'cancelled';
  v_amount := coalesce(v_infraction.reference_amount_usd, 0) * v_quantity
              * case when v_previous > 0 then v_factor else 1 end;

  insert into public.project_enforcement_actions (
    project_id, activity_id, action_type, status, title, description, recipient_id, created_by,
    issued_by, issued_at, due_at, infraction_code, quantity, occurrence, reference_amount_usd,
    payment_due, settlement
  ) values (
    p_project_id, p_activity_id, 'sancion', 'issued', left(v_infraction.description, 160),
    concat_ws(E'\n', format('%s · Manual 2026 §%s', v_infraction.code, v_infraction.section),
              nullif(btrim(p_note), '')),
    p_recipient_id, v_uid, v_uid, now(),
    internal.add_business_days(current_date, v_days)::timestamptz,
    p_code, v_quantity, v_previous + 1, v_amount, internal.add_business_days(current_date, v_days),
    'pendiente'
  ) returning * into v_action;

  insert into public.notifications (user_id, project_id, notification_type, title, body)
  values (p_recipient_id, p_project_id, 'enforcement_action', 'Sanción emitida',
          format('%s (%s). Monto de referencia: USD %s%s. Plazo: %s.', v_infraction.description,
                 v_infraction.code, to_char(v_amount, 'FM999G999G990'),
                 case when v_previous > 0 then ' (reincidencia ×' || v_factor::integer || ')' else '' end,
                 to_char(v_action.payment_due, 'DD/MM/YYYY')));
  perform internal.record_event(p_project_id, 'infraction_issued', null, 'issued',
    'project_enforcement_action', v_action.id, v_infraction.description,
    jsonb_build_object('code', p_code, 'occurrence', v_previous + 1, 'reference_amount_usd', v_amount,
      'recipient_id', p_recipient_id), false);
  return v_action;
end;
$$;

-- Control de Obras registra que la sanción se saldó (el pago ocurre fuera del CDE).
create function app.settle_infraction(p_action_id uuid, p_note text)
returns public.project_enforcement_actions
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_action public.project_enforcement_actions;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_action from public.project_enforcement_actions where id = p_action_id for update;
  if v_action.id is null or not app.can_read_enforcement_action(v_action) then
    raise exception 'La sanción no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(v_action.project_id) then
    raise exception 'Solo Control de Obras registra el pago' using errcode = '42501';
  end if;
  if v_action.settlement is null then
    raise exception 'Esta amonestación no es una sanción del catálogo' using errcode = 'CDE01';
  end if;
  if v_action.settlement = 'saldada' or v_action.status = 'cancelled' then
    raise exception 'La sanción ya está saldada o anulada' using errcode = 'CDE01';
  end if;
  update public.project_enforcement_actions
     set settlement = 'saldada', settled_at = now(), settled_by = app.current_user_id(),
         settlement_note = nullif(btrim(p_note), '')
   where id = p_action_id
  returning * into v_action;
  perform internal.record_event(v_action.project_id, 'infraction_settled', null, 'saldada',
    'project_enforcement_action', v_action.id, nullif(btrim(p_note), ''),
    jsonb_build_object('code', v_action.infraction_code), false);
  return v_action;
end;
$$;

-- Vencido el plazo sin saldar: «cargada a la cuenta de servicios» (aviso al propietario).
create function internal.charge_overdue_infractions() returns integer
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row record;
  v_count integer := 0;
begin
  for v_row in
    update public.project_enforcement_actions
       set settlement = 'cargada_cuenta'
     where settlement = 'pendiente' and status in ('issued', 'responded') and payment_due < current_date
    returning id, project_id, title, infraction_code, reference_amount_usd
  loop
    v_count := v_count + 1;
    perform internal.record_event(v_row.project_id, 'infraction_charged', 'pendiente', 'cargada_cuenta',
      'project_enforcement_action', v_row.id, v_row.title,
      jsonb_build_object('code', v_row.infraction_code), false);
    perform internal.notify_project(v_row.project_id, array['propietario', 'control_obras'],
      'enforcement_action', 'Sanción cargada a la cuenta de servicios',
      format('%s (%s): no se saldó en el plazo. Monto de referencia: USD %s.', v_row.title,
        v_row.infraction_code, to_char(v_row.reference_amount_usd, 'FM999G999G990')));
  end loop;
  return v_count;
end;
$$;

-- Revisión diaria (copia de 0066 con las sanciones vencidas).
create or replace function app.run_daily_checks() returns jsonb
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
  for v_row in
    update public.licenses set status = 'expired'
     where status = 'issued' and expires_at < current_date
    returning id, project_id, license_number
  loop
    v_expired := v_expired + 1;
    perform internal.record_event(v_row.project_id, 'license_expired', 'issued', 'expired', 'license',
      v_row.id, v_row.license_number, '{}'::jsonb, true);
  end loop;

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

  return jsonb_build_object('expired', v_expired, 'alerts', v_alerts, 'proposals', v_proposals,
    'charged', internal.charge_overdue_infractions());
end;
$$;

revoke all on function app.issue_infraction(uuid, text, uuid, numeric, text, uuid) from public;
revoke all on function app.settle_infraction(uuid, text) from public;
grant execute on function app.issue_infraction(uuid, text, uuid, numeric, text, uuid) to cde_app;
grant execute on function app.settle_infraction(uuid, text) to cde_app;
