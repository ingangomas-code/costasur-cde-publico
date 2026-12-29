-- =============================================================================
-- 0061 · La base de datos trabaja en hora de Santo Domingo
--
-- Postgres corría en UTC: current_date, los «::date» de los timestamptz, date_trunc('month',
-- now()) y los días hábiles se calculaban con la fecha de UTC. Entre las 20:00 y la
-- medianoche de Santo Domingo (UTC−4, sin horario de verano) eso es ya el día siguiente:
-- «hoy», «este mes», plazos y esperas salían corridos un día.
-- Con la zona de la base en America/Santo_Domingo, todas esas fechas son las de Casa de Campo.
-- Los timestamptz no cambian (siguen siendo instantes absolutos); solo su lectura como fecha.
-- La API y las pruebas abren sesiones nuevas, que toman este valor por defecto.
-- =============================================================================

do $$
begin
  execute format('alter database %I set timezone to %L', current_database(), 'America/Santo_Domingo');
end;
$$;

-- Y para el resto de esta sesión de migración (seeds incluidos).
set timezone to 'America/Santo_Domingo';
