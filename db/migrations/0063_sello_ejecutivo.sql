-- ==================================================================================
-- 0063 - Juego ejecutivo sellado con QR (R2.5)
--
-- Cuando los planos técnicos quedan aprobados (el expediente pasa a inicio de obra), cada plano
-- publicado del juego ejecutivo puede descargarse sellado: el sello de Planificación y Diseño,
-- la marca «SIMULACIÓN · no válido» (hasta que Costasur lo autorice) y un QR a la página pública
-- de verificación (U7).
--
-- El sello se registra por versión (sealed_versions) con un token aleatorio. La verificación
-- pública (app.verify_seal) no necesita sesión y no devuelve datos personales: código del
-- expediente y de la propiedad, sector, plano, versión, sha256, si sigue vigente y la licencia.
-- ==================================================================================

-- Categorías del juego ejecutivo (el paquete de planos técnicos, sin el contrato de energía).
create function internal.sealable_categories() returns text[]
language sql immutable
as $$
  select array['arquitectonico', 'estructural', 'electrico', 'hidrosanitario', 'climatizacion',
               'paisajismo', 'memoria_descriptiva']
$$;

create table public.sealed_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  document_version_id uuid not null unique references public.document_versions (id) on delete cascade,
  -- 32 caracteres hexadecimales aleatorios (122 bits): no se adivina ni se deduce del expediente.
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  checksum_sha256 text not null,
  sealed_by uuid references public.profiles (id) on delete set null,
  sealed_at timestamptz not null default now()
);
create index sealed_versions_project_idx on public.sealed_versions (project_id, sealed_at desc);
create index sealed_versions_sealed_by_idx on public.sealed_versions (sealed_by);

alter table public.sealed_versions enable row level security;
create policy sealed_versions_read on public.sealed_versions for select to cde_app
  using (app.can_access_project(project_id));
grant select on public.sealed_versions to cde_app;

-- ¿Se puede sellar esta versión? Vigente, publicada, PDF, del juego ejecutivo, con los planos
-- técnicos aprobados y visible para quien lo pide.
create function app.can_seal_version(p_version_id uuid) returns boolean
language sql stable security definer set search_path = public, app, internal
as $$
  select coalesce((
    select d.current_version_id = v.id
       and v.cde_state = 'published'
       and v.mime_type = 'application/pdf'
       and d.category = any (internal.sealable_categories())
       and pr.phase in ('inicio_obra', 'obra_activa', 'cierre', 'archivo')
       and app.can_access_project(pr.id)
    from public.document_versions v
    join public.documents d on d.id = v.document_id
    join public.projects pr on pr.id = d.project_id
    where v.id = p_version_id
  ), false)
$$;

-- Sella una versión (o devuelve el sello que ya tenía). Lo usa la descarga «sellado».
create function app.seal_document_version(p_version_id uuid)
returns table (token text, checksum_sha256 text, sealed_at timestamptz, project_code text,
               document_title text, version_number integer)
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_version public.document_versions;
  v_project_id uuid;
  v_row public.sealed_versions;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select v.* into v_version from public.document_versions v where v.id = p_version_id;
  select d.project_id into v_project_id from public.documents d where d.id = v_version.document_id;
  if v_version.id is null or not app.can_access_project(v_project_id) then
    raise exception 'La versión no existe' using errcode = 'CDE04';
  end if;
  if not app.can_seal_version(p_version_id) then
    raise exception 'Solo se sellan los planos vigentes y publicados del juego ejecutivo en PDF, con los planos técnicos aprobados'
      using errcode = 'CDE01';
  end if;

  insert into public.sealed_versions (project_id, document_version_id, checksum_sha256, sealed_by)
  values (v_project_id, p_version_id, v_version.checksum_sha256, app.current_user_id())
  on conflict (document_version_id) do nothing
  returning * into v_row;
  if v_row.id is null then
    select * into v_row from public.sealed_versions s where s.document_version_id = p_version_id;
  else
    perform internal.record_event(v_project_id, 'version_sealed', null, null, 'document',
      v_version.document_id, null, jsonb_build_object('version', v_version.version_number), false);
  end if;

  return query
    select v_row.token, v_row.checksum_sha256, v_row.sealed_at, pr.project_code, d.title,
           v_version.version_number
    from public.documents d join public.projects pr on pr.id = d.project_id
    where d.id = v_version.document_id;
end;
$$;

-- Verificación pública del QR (U7): sin sesión y sin datos personales.
create function app.verify_seal(p_token text) returns jsonb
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
    'is_current', d.current_version_id = v.id and d.cde_state <> 'archive',
    'current_version_number', (select cv.version_number from public.document_versions cv
                                where cv.id = d.current_version_id),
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

revoke all on function app.can_seal_version(uuid) from public;
revoke all on function app.seal_document_version(uuid) from public;
revoke all on function app.verify_seal(text) from public;
grant execute on function app.can_seal_version(uuid) to cde_app;
grant execute on function app.seal_document_version(uuid) to cde_app;
grant execute on function app.verify_seal(text) to cde_app;
