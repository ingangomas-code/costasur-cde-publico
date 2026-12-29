# ADR 0001 — Postgres 17 con RLS y gates del workflow en la base de datos

- **Estado:** aceptada (Ola 0, noviembre de 2026)
- **Ámbito:** `db/migrations/**`, `api/src/db.ts`

## Contexto

El MVP anterior (Manus + Supabase) repartía las reglas entre la interfaz, políticas RLS de Supabase y migraciones parcheadas. Varias reglas de negocio vivían solo en la UI: bastaba una llamada directa a la API para saltarlas. Costasur necesita que «quién ve qué» y «qué fase sigue a cuál» se cumplan siempre, venga la petición de la web, de un script o de una integración futura.

## Decisión

- **PostgreSQL 17** en Docker (puerto propio 55432, volumen nombrado) como única fuente de verdad.
- **Row Level Security** en todas las tablas de `public`. La API se conecta con el rol `cde_app`, que **no** tiene `BYPASSRLS` ni `DELETE`: sin política, no hay acceso.
- La identidad entra en cada transacción con `set_config('app.user_id', …, true)` (equivale a `SET LOCAL`); las políticas la leen con `app.current_user_id()`, que solo acepta perfiles activos.
- Las **mutaciones de dominio** van en funciones `app.*` (`SECURITY DEFINER`, `search_path` fijo) que validan identidad, rol, fase y gate en una sola transacción. Ejemplos: `app.create_project`, `app.submit_workflow_review`, `app.authorize_contractor`, `app.resolve_contractor_request`.
- **Gates reales:** autorización inicial → anteproyecto → planos técnicos (con aprobación previa de cada disciplina) → autorización del contratista → inicio de obra → obra activa → cierre/archivo. La UI refleja las reglas; no las sustituye.
- **Auditoría y notificaciones por trigger**, nunca desde la UI. Eventos y auditoría son append-only; documentos y registros se archivan, no se borran.
- Errores con SQLSTATE propios (`42501` → 403, `CDE04` → 404, `CDE01` → 409) que la API traduce de forma centralizada.

## Consecuencias

- Una persona con un cliente SQL conectado como `cde_app` tiene exactamente los mismos permisos que en la web. Las pruebas de BD (`db/tests`) recorren la matriz rol × tabla × operación y cada gate, en positivo y en negativo.
- Cambiar una política o una función de autorización es **sensible**: requiere migración nueva, prueba y revisión del autor.
- Coste: las políticas llaman a funciones `SECURITY DEFINER` por fila. La migración 0040 añade índices de keyset para que los listados corten con `LIMIT` en lugar de evaluar RLS en toda la tabla (`npm run db:perf` mide el efecto). Para roles con acceso disperso (un arquitecto con pocos expedientes entre miles) el coste por fila sigue presente; optimizar las funciones de autorización sería un cambio sensible aparte.

## Alternativas descartadas

- **Autorización solo en la API (middleware):** más simple de escribir, pero cualquier consulta nueva olvidada filtraría datos. RLS falla «cerrado».
- **ORM con reglas en el modelo:** añade una capa que oculta el SQL real y no protege accesos fuera de la API.
- **Seguir en Supabase:** dependencia externa, migraciones heredadas con parches y sin control fino del rol de conexión.
