-- 0013 — Una versión nueva idéntica a la vigente no se registra.
--
-- Hallazgo de la evaluación con planos reales (nov. 2026): subir otra vez el mismo PDF como v2
-- creaba una versión con el mismo sha256 que la v1, que volvía a pasar por revisión sin cambio
-- alguno. La regla vive en la BD (trigger), no en la API: vale para cualquier cliente.
-- Volver al contenido de una versión ANTERIOR (no la vigente) sigue permitido.

create function internal.reject_identical_version() returns trigger
language plpgsql security definer set search_path = public, internal
as $$
begin
  if exists (
    select 1
    from public.documents d
    join public.document_versions v on v.id = d.current_version_id
    where d.id = new.document_id and v.checksum_sha256 = new.checksum_sha256
  ) then
    raise exception 'El archivo es idéntico a la versión vigente: no hay cambios que registrar'
      using errcode = 'CDE01';
  end if;
  return new;
end;
$$;

create trigger document_versions_reject_identical
  before insert on public.document_versions
  for each row execute function internal.reject_identical_version();
