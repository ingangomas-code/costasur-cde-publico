-- ==================================================================================
-- 0090 - Documentación de Costasur en el visor
--
-- El visor tiene dos vistas: Planos (los espacios) y Documentación: lo que Costasur emite o
-- comunica en el expediente (cartas, licencias, informes y avisos). Un documento es «de Costasur»
-- si lo registró alguien con un rol de Costasur (no propietario, arquitecto ni contratista).
--
-- app.costasur_issuer dice qué área lo emitió. Es security definer porque quien consulta (por
-- ejemplo, el propietario) no lee los roles de los demás; solo devuelve el nombre del área, nunca
-- datos de la persona. Los documentos se siguen leyendo con su RLS.
-- ==================================================================================

create function app.costasur_issuer(p_user_id uuid) returns text
language sql stable security definer set search_path = public, app
as $$
  select coalesce(
           d.name,
           case ur.role_key
             when 'admin_general' then 'Administración General'
             when 'gobernanza' then 'Gobernanza'
             else 'Costasur'
           end
         )
  from public.user_roles ur
  left join public.departments d on d.id = ur.department_id
  where ur.user_id = p_user_id
    and ur.is_active
    and ur.role_key not in ('propietario', 'arquitecto', 'contratista')
  order by (d.name is null), ur.granted_at
  limit 1
$$;

comment on function app.costasur_issuer(uuid) is
  'Área de Costasur que emitió un documento (null si quien lo registró no es de Costasur). 0090.';

grant execute on function app.costasur_issuer(uuid) to cde_app;
