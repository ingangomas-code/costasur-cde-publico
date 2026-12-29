-- =============================================================================
-- 0040 · Índices de rendimiento (Ola 3, agente J)
-- Solo índices: no cambia tablas, políticas, funciones ni permisos.
--
-- 1. Listados paginados por keyset (`order by created_at desc, id desc limit N`).
--    Sin un índice con ese orden, Postgres lee TODAS las filas, evalúa la política RLS en
--    cada una (funciones app.* por fila) y después ordena. Con el índice recorre en orden y
--    el LIMIT corta en cuanto tiene N filas visibles. Medido con `npm run db:perf`.
-- 2. Calendario: la ventana [from, to) se resuelve por `ends_at > from`; con (ends_at,
--    starts_at) ambas condiciones son de índice y el pasado no se recorre.
-- 3. Toda clave foránea con índice (docs/ENGINEERING.md §4); lo comprueba
--    db/tests/perf.indexes.test.mjs para las migraciones futuras.
--
-- Nota de producción: en una base grande ya poblada conviene crear estos índices con
-- CREATE INDEX CONCURRENTLY fuera de la transacción de migración.
-- =============================================================================

-- 1. Listados ---------------------------------------------------------------
-- GET /api/projects
create index projects_created_idx on public.projects (created_at desc, id desc);
-- GET /api/projects/:id/documents
create index documents_project_created_idx
  on public.documents (project_id, created_at desc, id desc);
-- GET /api/requests (bandeja de Control), con y sin filtro de estado,
-- y GET /api/projects/:id/requests
create index contractor_requests_created_idx
  on public.contractor_requests (created_at desc, id desc);
create index contractor_requests_status_created_idx
  on public.contractor_requests (status, created_at desc, id desc);
create index contractor_requests_project_created_idx
  on public.contractor_requests (project_id, created_at desc, id desc);
-- GET /api/notifications (todas; las no leídas ya usan notifications_user_idx)
create index notifications_user_created_idx
  on public.notifications (user_id, created_at desc, id desc);

-- 2. Calendario ---------------------------------------------------------------
-- GET /api/calendar/activities?from&to
create index calendar_activities_window_idx on public.calendar_activities (ends_at, starts_at);

-- 3. Claves foráneas sin índice ------------------------------------------------
create index user_roles_department_idx on public.user_roles (department_id);
create index user_roles_granted_by_idx on public.user_roles (granted_by);
create index property_events_actor_idx on public.property_events (actor_id);
create index projects_created_by_idx on public.projects (created_by);
create index project_members_approved_by_idx on public.project_members (approved_by);
create index project_members_department_idx on public.project_members (department_id);
create index project_members_invited_by_idx on public.project_members (invited_by);
create index documents_created_by_idx on public.documents (created_by);
create index documents_current_version_idx on public.documents (current_version_id);
create index document_versions_uploaded_by_idx on public.document_versions (uploaded_by);
create index document_annotations_author_idx on public.document_annotations (author_id);
create index reviews_department_idx on public.reviews (department_id);
create index reviews_reviewer_idx on public.reviews (reviewer_id);
create index workflow_events_actor_idx on public.workflow_events (actor_id);
create index contractor_requests_requested_by_idx on public.contractor_requests (requested_by);
create index inspections_inspector_idx on public.inspections (inspector_id);
create index inspections_report_document_idx on public.inspections (report_document_id);
create index inspections_request_idx on public.inspections (request_id);
create index logbook_author_idx on public.logbook_entries (author_id);
create index incidents_assigned_to_idx on public.incidents (assigned_to);
create index incidents_reporter_idx on public.incidents (reporter_id);
create index licenses_document_idx on public.licenses (document_id);
create index licenses_issued_by_idx on public.licenses (issued_by);
create index notifications_project_idx on public.notifications (project_id);
create index audit_events_actor_idx on public.audit_events (actor_id);
create index audit_events_project_idx on public.audit_events (project_id);
