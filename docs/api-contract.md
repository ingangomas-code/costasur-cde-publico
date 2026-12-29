# Contrato de API — Costasur CDE

Fuente de verdad de los endpoints. Se actualiza **en el mismo PR** que cambia un endpoint. Estado: ✅ implementado · ⏳ Ola 1.

## Convenciones

- Prefijo `/api`. JSON en entrada y salida; subidas con `multipart/form-data`.
- Identidad: cookie firmada `cde_persona` (modo persona) o cabecera `x-cde-user` (solo pruebas y modo persona). Toda ruta de datos usa `requireUser` + `withUser` (RLS con la identidad real).
- Respuestas: objeto con clave nombrada (`{ project }`, `{ projects }`). Fechas ISO 8601, ids UUID.
- Errores: `{ "error": "mensaje en español", "details"?: [...] }`. 400 entrada inválida (zod) · 401 sin sesión · 403 no autorizado (`42501`) · 404 no existe o no visible (`CDE04`) · 409 regla de workflow (`CDE01`).
- Listados: `?limit=` (máx. 100, por defecto 50) y `?cursor=`; orden estable.
- Tipos de entrada/salida en `shared/src/`.
- Las mutaciones de dominio delegan en funciones `app.*` (columna «BD»); la API no reimplementa reglas.

## Sesión — módulo `auth` (✅)

| Método | Ruta                 | Descripción                                    | BD                         |
| ------ | -------------------- | ---------------------------------------------- | -------------------------- |
| GET    | `/api/health`        | Salud de API y BD                              | —                          |
| GET    | `/api/me`            | Perfil y roles activos (`me: null` sin sesión) | `app.me()`                 |
| GET    | `/api/auth/personas` | Personas demo (solo modo persona)              | `app.list_demo_personas()` |
| POST   | `/api/auth/persona`  | `{ userId }` → fija cookie                     | —                          |
| POST   | `/api/auth/logout`   | Cierra la sesión                               | —                          |

## Inventario y expedientes — Agente B (`api/src/routes/{properties,projects,workflow,metrics}.ts`)

Tipos: `shared/src/projects.ts`. Listados: `{ <recurso>: [...], nextCursor }`; `nextCursor` es opaco (base64url) y `null` en la última página. Las columnas `date` viajan como `YYYY-MM-DD`; los `numeric` de nivel superior como string y los anidados (jsonb) como number. En las rutas `/api/projects/:id/*` la API comprueba antes la visibilidad: **404** si el expediente no existe o no es visible y, en los listados internos, **403** si es visible pero el rol no ve información interna (`app.can_see_internal`, p. ej. el propietario).

| Método | Ruta                                 | Descripción                                                                                                                                        | BD                           |
| ------ | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| GET    | `/api/properties` ✅                 | Activos visibles + expedientes no archivados. Orden: `property_code`                                                                               | RLS                          |
| GET    | `/api/properties/:id` ✅             | Activo + todos sus expedientes + historial (últimos 100 `property_events`; vacío si el rol no lo ve)                                               | RLS                          |
| POST   | `/api/properties` ✅                 | Alta (Gobernanza/Admin): `{ propertyCode, propertyType, name, address?, sector?, ownerUserId?, areaM2?, latitude?, longitude?, status?, … }` → 201 | RLS `properties_insert`      |
| PATCH  | `/api/properties/:id` ✅             | Corrección de metadata (todo salvo `propertyCode`; admite `null`; `status: archived` archiva). Queda en el historial                               | RLS + trigger                |
| GET    | `/api/projects` ✅                   | `?phase=&status=&propertyId=&limit=&cursor=` expedientes visibles con `property` resumido. Orden: `created_at desc`                                | RLS                          |
| GET    | `/api/projects/:id` ✅               | Expediente + activo + miembros no revocados (nombre si el perfil es visible) + `summary` de conteos (calculados con RLS)                           | RLS                          |
| POST   | `/api/projects` ✅                   | `{ propertyId, title, projectType, architectEmail, projectCode? }` → 201                                                                           | `app.create_project`         |
| GET    | `/api/projects/:id/stage-missing` ✅ | Qué falta para cerrar la etapa actual (anteproyecto o planos técnicos); 404 al propietario                                                         | `app.stage_missing` (0012)   |
| GET    | `/api/projects/:id/events` ✅        | Bitácora de eventos (el propietario solo ve los marcados). Orden: `created_at desc`                                                                | RLS                          |
| GET    | `/api/projects/:id/reviews` ✅       | `?stage=` revisiones con revisor, departamento y documento (interno: 403 al propietario)                                                           | RLS                          |
| POST   | `/api/projects/:id/reviews` ✅       | `{ documentVersionId, stage, decision, comment? }` → 201 `{ project }`                                                                             | `app.submit_workflow_review` |
| POST   | `/api/projects/:id/contractor` ✅    | `{ contractorEmail }` → `{ member }` (solo el propietario, en `inicio_obra`)                                                                       | `app.authorize_contractor`   |
| POST   | `/api/projects/:id/status` ✅        | `{ status: obra_activa \| critica \| paralizada \| finalizada, comment? }` (Control de Obras)                                                      | `app.set_project_status`     |
| GET    | `/api/metrics/overview` ✅           | Conteos por tipo/fase/estado, obras activas y avance **físico** medio, incidencias, solicitudes e inspecciones pendientes. 403 al propietario      | RLS                          |

### Solicitud de proyecto iniciada por el contratista (`contractor-project-requests.ts`, migración 0020)

| Método | Ruta                                             | Descripción                                                                                                                                                             | BD                                      |
| ------ | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| GET    | `/api/contractor-project-requests` ✅            | `?status=` las ven quien solicita, Legal, Control de Obras y Administración                                                                                             | RLS                                     |
| GET    | `/api/contractor-project-requests/:id` ✅        | Detalle (404 si no es visible)                                                                                                                                          | RLS                                     |
| POST   | `/api/contractor-project-requests` ✅            | Contratista: `{ propertyReference, projectTitle, projectType, ownerName, ownerEmail, architectEmail?, companyName, companyPhone?, workItems, estimatedDuration }` → 201 | `app.create_contractor_project_request` |
| POST   | `/api/contractor-project-requests/:id/review` ✅ | `{ department: legal \| control_obras, decision: in_review \| approved \| rejected, note? }`. Con ambas aprobaciones se abre el expediente (`project_id`)               | `app.review_contractor_project_request` |

## Obra — Agente B (`api/src/routes/{requests,logbook,incidents,inspections,licenses}.ts`)

Tipos: `shared/src/works.ts`. Todas las escrituras pasan por funciones `app.*` (migración 0021 para bitácora, incidencias, inspecciones y licencias).

| Método | Ruta                               | Descripción                                                                                                            | BD                               |
| ------ | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| GET    | `/api/projects/:id/requests` ✅    | `?status=` solicitudes del contratista (interno)                                                                       | RLS                              |
| POST   | `/api/projects/:id/requests` ✅    | `{ requestType, requestedDate?, description? }` → 201                                                                  | `app.create_contractor_request`  |
| GET    | `/api/requests` ✅                 | Bandeja de Control de Obras (`?status=&projectId=`), con código y fase del expediente. 403 a otros roles               | RLS                              |
| POST   | `/api/requests/:id/resolve` ✅     | `{ status, comment? }` (aprobar `inicio_obra` activa la obra; programar una inspección la crea)                        | `app.resolve_contractor_request` |
| GET    | `/api/projects/:id/logbook` ✅     | Bitácora física (interno). Orden: `entry_date desc`                                                                    | RLS                              |
| POST   | `/api/projects/:id/logbook` ✅     | `{ entryDate?, progressPercent?, title, description, weather? }` → 201 (contratista o Control, solo en obra activa)    | `app.add_logbook_entry`          |
| GET    | `/api/projects/:id/incidents` ✅   | `?status=&severity=` incidencias (interno)                                                                             | RLS                              |
| POST   | `/api/projects/:id/incidents` ✅   | `{ severity?, title, description }` → 201 (cualquier miembro interno)                                                  | `app.report_incident`            |
| PATCH  | `/api/incidents/:id` ✅            | `{ status?, severity?, assignedTo?, resolution? }` (Control). Resolver o cerrar exige resolución                       | `app.update_incident`            |
| GET    | `/api/projects/:id/inspections` ✅ | `?status=` inspecciones (interno)                                                                                      | RLS                              |
| POST   | `/api/projects/:id/inspections` ✅ | `{ inspectionType, scheduledAt?, inspectorId?, requestId? }` → 201 (Control, desde `inicio_obra`)                      | `app.schedule_inspection`        |
| PATCH  | `/api/inspections/:id` ✅          | `{ status?, scheduledAt?, inspectorId?, findings?, reportDocumentId? }`. Completar exige hallazgos                     | `app.update_inspection`          |
| GET    | `/api/projects/:id/licenses` ✅    | `?status=` licencias (las ve también el propietario)                                                                   | RLS                              |
| POST   | `/api/projects/:id/licenses` ✅    | `{ licenseType, licenseNumber, status?: draft \| issued, expiresAt?, documentId? }` → 201 (Control)                    | `app.create_license`             |
| PATCH  | `/api/licenses/:id` ✅             | `{ status?, expiresAt?, documentId? }`: draft → issued/revoked; issued → suspended/expired/revoked; suspended → issued | `app.update_license`             |

## Documentos — Agente C (`api/src/routes/{documents,annotations}.ts`, `api/src/storage/`)

| Método | Ruta                                        | Descripción                                                                                                                                                                            | BD                                  |
| ------ | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| GET    | `/api/projects/:id/documents` ✅            | `?category=&limit=&cursor=` → `{ documents, nextCursor }`; cada documento trae `current_version`. 404 si el expediente no es visible                                                   | RLS                                 |
| POST   | `/api/projects/:id/documents` ✅            | multipart: `file`, `category`, `title`, `description?`, `visibleToOwner?`, `submit?` (por defecto `true`) → 201 `{ document, version }`                                                | `app.register_document`             |
| GET    | `/api/documents/:id` ✅                     | `{ document, versions }` (versiones de la más nueva a la más antigua)                                                                                                                  | RLS                                 |
| POST   | `/api/documents/:id/versions` ✅            | multipart: `file`, `submit?` → 201 `{ document, version }` (v2, v3…; pasa a ser la vigente)                                                                                            | `app.add_document_version`          |
| POST   | `/api/document-versions/:id/submit` ✅      | Borrador → sometido → `{ version }`. 409 si no es la vigente en borrador                                                                                                               | `app.submit_document_version`       |
| GET    | `/api/document-versions/:id/file` ✅        | Archivo con `Range` (206/416), `Content-Disposition` (`inline`; `?download=1` → `attachment`), `ETag` = sha256. 404 si RLS no deja leer                                                | RLS                                 |
| GET    | `/api/document-versions/:id/annotations` ✅ | `?page=` → `{ annotations }` (el propietario solo ve las `published`)                                                                                                                  | RLS                                 |
| POST   | `/api/document-versions/:id/annotations` ✅ | `{ annotationType, pageNumber?, x?, y?, width?, height?, content?, visibility? }` → 201 `{ annotation }`. Solo Costasur (0091): ni el propietario, ni el arquitecto, ni el contratista | RLS `document_annotations_*`        |
| GET    | `/api/documents/:id/annotations` ✅         | Comentarios de todas las versiones, con `version_number`, `author_label` (área o papel, sin datos personales) y `replies` (0091)                                                       | RLS                                 |
| POST   | `/api/annotations/:id/replies` ✅           | `{ content }` → 201 `{ reply }`. Arquitecto, contratista y Costasur, sobre un comentario abierto que ven; el propietario no (403)                                                      | RLS `document_annotation_replies_*` |
| GET    | `/api/projects/:id/correspondence` ✅       | Documentación del visor: `{ documents, forms, messages }`. Cartas de Costasur (0090), formularios del expediente (0091) y avisos propios                                               | RLS                                 |
| PATCH  | `/api/annotations/:id` ✅                   | `{ status?, content?, visibility? }` (al menos uno). Solo el autor o Administración                                                                                                    | RLS                                 |

- **Respuestas:** las versiones nunca exponen `storage_path`; `file_size_bytes` es `number`. Tipos en `shared/src/documents.ts`.
- **Errores propios de la subida:** 400 sin archivo, campos inválidos o sin multipart · 413 supera `CDE_MAX_UPLOAD_MB` · 415 tipo no permitido o extensión que no coincide con el contenido · 403 si la BD rechaza la carga (categoría o fase) · 404 si el expediente o el documento no es visible.
- **Tipos aceptados (por _magic bytes_, no por el MIME del cliente):** PDF, PNG, JPG/JPEG, DOCX, DWG y DXF (texto o binario). La extensión del nombre debe coincidir con el contenido.
- **Almacenamiento:** adaptador `StorageAdapter` (`put`, `stream` con rango, `stat`, `remove`); implementación en disco bajo `CDE_STORAGE_DIR/<project>/<document>/<version>_<nombre-saneado>` (los ids los genera la API; una ruta relativa se resuelve desde la raíz del repo). Flujo: recibir en `CDE_STORAGE_DIR/.tmp` → sha256 + tamaño + tipo → comprobar visibilidad → mover atómicamente → función SQL en la misma transacción → si algo falla (incluido el COMMIT), se borra el archivo.

## Gobernanza, notificaciones y calendario — Agente C (`api/src/routes/{governance,audit,notifications,governance-requests,calendar}.ts`)

### Usuarios, roles y membresías (solo Gobernanza y Administración; 403 para el resto)

| Método | Ruta                                 | Descripción                                                                                               | BD                                    |
| ------ | ------------------------------------ | --------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| GET    | `/api/governance/users` ✅           | `?q=&status=&limit=&cursor=` → `{ users, nextCursor }`: perfil (sin `password_hash`) + roles + membresías | RLS (`can_govern`)                    |
| GET    | `/api/governance/users/:id` ✅       | `{ user }`. Administración General no ve ni gestiona cuentas de propietarios: 404 (ADR 0012)              | RLS                                   |
| PATCH  | `/api/governance/users/:id` ✅       | `{ status: pending \| active \| suspended }` → `{ user }`                                                 | RLS + triggers de guardia y auditoría |
| POST   | `/api/governance/users/:id/roles` ✅ | `{ roleKey, departmentId? }` → 201 `{ role }`; reactiva si existía inactivo; 409 si ya está activo        | RLS + guardia 0032                    |
| PATCH  | `/api/governance/roles/:id` ✅       | `{ isActive }` → `{ role }`                                                                               | RLS + guardia 0032                    |
| POST   | `/api/governance/memberships` ✅     | `{ projectId, userId, membershipRole, departmentId?, status? }` → 201 `{ membership }`; 409 si ya existe  | RLS                                   |
| PATCH  | `/api/governance/memberships/:id` ✅ | `{ status: pending \| active \| revoked }` (nunca se borran: se revocan)                                  | RLS                                   |
| GET    | `/api/audit` ✅                      | `?entityType=&entityId=&projectId=&actorId=&limit=&cursor=` → `{ events, nextCursor }`                    | RLS                                   |

Guardia 0032: solo el Administrador General concede o retira `admin_general` y `gobernanza` (403) y nunca se desactiva ni suspende al último administrador activo (409).

### Solicitudes de gobernanza (migración 0031)

| Método | Ruta                                      | Descripción                                                                                                                                                                                 | BD                               |
| ------ | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| GET    | `/api/governance/requests` ✅             | `?status=&type=&limit=&cursor=` → `{ requests, nextCursor }` (Gobernanza ve todas; el resto, las que pidió o le afectan)                                                                    | RLS                              |
| GET    | `/api/governance/requests/:id` ✅         | `{ request }`                                                                                                                                                                               | RLS                              |
| POST   | `/api/governance/requests` ✅             | `{ requestType, targetUserId?, targetEmail?, targetDisplayName?, targetRole?, departmentId?, propertyId?, projectId?, notes? }` → 201 (`new_user`, `role_assignment`, `ownership_transfer`) | `app.create_governance_request`  |
| POST   | `/api/governance/requests/:id/resolve` ✅ | `{ status: in_review \| approved \| rejected, decisionNote? }` (motivo obligatorio al rechazar). Aprobar ejecuta el cambio                                                                  | `app.resolve_governance_request` |
| POST   | `/api/governance/requests/:id/cancel` ✅  | `{ note? }`; solo quien la creó, mientras siga abierta                                                                                                                                      | `app.cancel_governance_request`  |

Reglas: piden altas y roles Legal, Control de Obras, Revisión Técnica, Arquitectura y Gobernanza; las transferencias, Legal y Gobernanza. Resuelven Gobernanza o Administración, nunca quien la pidió. Aprobar una transferencia cambia `properties.owner_user_id` (historial del activo por trigger) y pasa la membresía «propietario» de los expedientes abiertos del activo al nuevo titular.

### Notificaciones (las generan triggers y funciones SQL; cada usuario ve solo las suyas)

| Método | Ruta                             | Descripción                                                                      | BD  |
| ------ | -------------------------------- | -------------------------------------------------------------------------------- | --- |
| GET    | `/api/notifications` ✅          | `?unread=true&limit=&cursor=` → `{ notifications, unreadCount, nextCursor }`     | RLS |
| POST   | `/api/notifications/:id/read` ✅ | `{ notification }` (idempotente: conserva la primera lectura); 404 si no es tuya | RLS |
| POST   | `/api/notifications/read-all` ✅ | `{ updated }`                                                                    | RLS |

### Calendario nativo, supervisor y amonestaciones (migración 0030)

| Método | Ruta                                           | Descripción                                                                                                                                                                                       | BD                                 |
| ------ | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| GET    | `/api/calendar/activities` ✅                  | `?from=&to=` (ISO, máx. 93 días) `&projectId=&departmentId=&supervisorId=` → `{ activities }`                                                                                                     | RLS                                |
| GET    | `/api/calendar/activities/:id` ✅              | `{ activity, participants }`                                                                                                                                                                      | RLS                                |
| POST   | `/api/calendar/activities` ✅                  | `{ activityType, title, startsAt, endsAt, projectId?, departmentId?, supervisorId?, description?, allDay?, location?, visibility?, contractorRequestId?, inspectionId? }` → 201. 409 si se solapa | `app.create_calendar_activity`     |
| POST   | `/api/calendar/activities/:id/reschedule` ✅   | `{ startsAt, endsAt }` → `{ activity }` (estado `rescheduled`; 409 si se solapa)                                                                                                                  | `app.reschedule_calendar_activity` |
| POST   | `/api/calendar/activities/:id/status` ✅       | `{ status: scheduled \| in_progress \| completed \| cancelled }`                                                                                                                                  | `app.set_calendar_activity_status` |
| POST   | `/api/calendar/activities/:id/participants` ✅ | `{ userId, participantRole? }` → 201 `{ participants }` (miembros activos del expediente)                                                                                                         | `app.add_calendar_participant`     |
| POST   | `/api/calendar/activities/:id/response` ✅     | `{ response: accepted \| declined \| tentative }` (cada participante por sí mismo)                                                                                                                | `app.respond_calendar_activity`    |
| GET    | `/api/calendar/slots` ✅                       | `?durationMinutes=&startDate=&projectId=&supervisorId=&departmentId=&limit=&dayStart=&dayEnd=&days=` → `{ slots }` (lunes a viernes, hora de Santo Domingo)                                       | `app.find_calendar_slots`          |
| GET    | `/api/calendar/supervisors` ✅                 | `?departmentId=` → `{ supervisors }` (solo personal de departamentos)                                                                                                                             | `app.list_calendar_supervisors`    |
| GET    | `/api/projects/:id/supervisor` ✅              | `{ assignments }` (la activa primero)                                                                                                                                                             | RLS                                |
| POST   | `/api/projects/:id/supervisor` ✅              | `{ supervisorId, notes? }` → 201 `{ assignment }` (revoca la anterior)                                                                                                                            | `app.assign_project_supervisor`    |
| GET    | `/api/projects/:id/enforcement-actions` ✅     | `{ actions }` (Control, Gobernanza o el destinatario una vez emitida)                                                                                                                             | RLS                                |
| POST   | `/api/projects/:id/enforcement-actions` ✅     | `{ actionType: amonestacion \| sancion, title, description, recipientId, activityId?, incidentId?, dueAt? }` → 201 (borrador; sin importes)                                                       | `app.create_enforcement_action`    |
| POST   | `/api/enforcement-actions/:id/status` ✅       | `{ status: issued \| responded \| resolved \| cancelled, note? }` (responde el destinatario; lo demás, Control de Obras)                                                                          | `app.set_enforcement_status`       |

Solapes: un supervisor o un expediente no pueden tener dos actividades vigentes (`scheduled`, `in_progress`, `rescheduled`) que se crucen (intervalos `[inicio, fin)`; las contiguas sí). Tipos en `shared/src/{governance,calendar}.ts`.

## Base de conocimiento normativa — `api/src/routes/kb.ts` (ADR 0008, migración 0050)

Lectura para cualquier usuario con sesión (401 sin ella). Sin escritura por la API.

| Método y ruta                                       | Descripción                                                                                                                                                                                                           |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/kb/documentos`                            | Normativa y plantillas en blanco: `code`, `version`, `title`, `effective_from`, `prevails`, `kind` (`normativa` · `plantilla`).                                                                                       |
| `GET /api/kb/documentos/:code/archivo`              | El PDF (inline). 404 si el código no existe. Se sirve desde `fixtures/costasur/` (sin datos personales).                                                                                                              |
| `GET /api/kb/buscar?q=&limit=`                      | Texto completo en español (`q` ≥ 2 caracteres, `limit` ≤ 20). Cada resultado cita `document_code`, `section`, `page` y un `excerpt` con los términos entre «». El Manual 2026 va primero.                             |
| `GET /api/kb/sectores` · `GET /api/kb/sectores/:id` | Los 33 sectores de la Guía de áreas con tipología (T1–T4), retiros, alturas, NPT, techo plano y si se tratan como punto de villa.                                                                                     |
| `GET /api/kb/infracciones`                          | Las 38 infracciones con monto de referencia (no se cobra) y las reglas de reincidencia y plazo.                                                                                                                       |
| `POST /api/kb/evaluar-densidad`                     | Cuerpo `{ lotAreaM2, footprintM2?, totalConstructionM2?, greenAreaM2?, pavingAreaM2?, lots? }`. Devuelve `checks` (`cumple` · `aviso` · `falta_dato` por regla) y `hasWarnings`. Fuera de norma avisa; nunca bloquea. |

## Reorientación R1 — activos y expedientes (migraciones 0051–0053)

| Método y ruta                         | Descripción                                                                                                                                                                                                                                                        |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/properties/mapa`            | Inventario visible completo, sin paginar, para el mapa general (mismo formato que el listado).                                                                                                                                                                     |
| `GET /api/properties/:id`             | Ahora incluye `setbacks` (retiros efectivos) y `sector_rule` (reglas del sector).                                                                                                                                                                                  |
| `PATCH /api/properties/:id/terreno`   | Datos del terreno (`sectorId`, `areaM2`, `lotFrontM`, `lotDepthM`, `lotPolygon`, `adjacentTo`, `meanElevationM`, `elevationDropM`, `neighbors`, `easements`, `mergedLots`, `setbackOverrides`, `cadastralDesignation`). Mensura, Legal o Gobernanza; 403 al resto. |
| `POST /api/properties/:id/estatus`    | `{ buildStatus: "solar" \| "villa", reason }`. Control de Obras o Gobernanza; 409 si ya tiene ese estatus.                                                                                                                                                         |
| `POST /api/projects/:id/tramitadores` | `{ userIds: [uuid, uuid?] }`: quién somete (arquitecto, contratista o propietario activos; máximo dos). Solo el propietario o Gobernanza.                                                                                                                          |

Tipos de trámite (`project_type`): `obra_nueva`, `remodelacion`, `anexo`, `demolicion`, `mantenimiento`, `paisajismo`, `paneles_solares`; cada expediente expone `procedure_track` (`mayor` · `paneles` · `registro`) y `norm_version`. Tenencia (`property_type`): `solar`, `punto_de_villa`, `apartamento`, `townhouse`, con `build_status` `solar` → `villa`.

## Supervisión e indicadores de departamentos (migraciones 0054 y 0055, ADR 0010)

| Método y ruta                                           | Quién                            | Descripción                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/admin/supervision`                            | Administración General           | Trabajo pendiente y atrasado por departamento, por persona y por fase; lista de trabajos atrasados. Sin datos de propietarios.                                                                                                                                                                                                           |
| `GET /api/admin/supervision/proyectos/:id`              | Administración General           | Responsables, trabajo pendiente y dictámenes e inspecciones de un expediente.                                                                                                                                                                                                                                                            |
| `GET /api/indicadores/control-obras`                    | Administración, Control de Obras | `scope`: `departamento` (Administración y jefe del departamento: además `team` con cada supervisor) o `supervisor` (sus obras, `team: null`). Indicadores I1–I8 con su meta, desglose (`breakdown`), visitas, solicitudes, carga y capacidad, alertas, `contractors` (ICC provisional) e `iccFormula`. Lo no definido llega como `null`. |
| `GET /api/indicadores/control-obras/asignacion?sector=` | Administración, jefe de Control  | Carga de cada supervisor y a quién le toca una obra nueva en ese sector (propuesta).                                                                                                                                                                                                                                                     |
| `GET /api/indicadores/arquitectura`                     | Administración, Revisión Técnica | Indicadores A1–A7, dictámenes por resultado (`decisions`) y por semana, cola por revisor, expedientes por fase y planos en espera de disciplinas.                                                                                                                                                                                        |

## Autorización del propietario — `api/src/routes/authorization.ts` (R2.1, migración 0056)

| Endpoint                                        | Quién                                                          | Qué hace                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/projects/:id/autorizacion`            | Participantes del expediente (también el arquitecto pendiente) | `{ track, phase, current, pending, history, candidates }`: vía y fase, autorización vigente, evidencia a la espera de Revisión Técnica, historial y profesionales que se pueden autorizar.                                                                                                                                            |
| `POST /api/projects/:id/autorizacion/confirmar` | Solo el propietario                                            | `{ professionalId, license?, scope, submitterIds? }`. En autorización inicial: activa al profesional, marca a los tramitadores, archiva la carta pendiente y abre la fase siguiente según la vía. Después: sustituye la autorización vigente sin mover la fase. 400 si el alcance no existe en la vía; 409 con el expediente cerrado. |
| `POST /api/projects/:id/autorizacion/evidencia` | Quien puede cargar la carta (propietario o arquitecto)         | `{ documentId, evidenceType: "correo" \| "carta", senderEmail?, authorizedOn, professionalId, license?, scope, submitterIds? }` → 201 con `sender_matches` (`false` = aviso: el remitente no es el propietario registrado).                                                                                                           |

## Formulario de Entrega y takeoff — `api/src/routes/delivery-form.ts` (R2.2, migración 0058)

| Endpoint                                         | Quién                        | Qué hace                                                                                                                                                                  |
| ------------------------------------------------ | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/projects/:id/formulario`               | Participantes del expediente | `{ form, takeoff }`: formulario guardado (con la foto del takeoff si se sometió) y takeoff de lo guardado.                                                                |
| `POST /api/projects/:id/formulario/takeoff`      | Participantes del expediente | `{ data }` → `{ takeoff }`: evalúa sin guardar (takeoff en vivo). Cada regla: `cumple`, `aviso` o `falta_dato`, con su límite y su fuente en `kb`.                        |
| `PATCH /api/projects/:id/formulario`             | Tramitador o propietario     | `{ data }` con campos numéricos (null borra). Guarda por partes; cambiar algo después de someter obliga a someter de nuevo. 400 con campos desconocidos o negativos.      |
| `POST /api/projects/:id/formulario/someter`      | Tramitador, en anteproyecto  | 409 con la lista de lo que falta (G2); los avisos no bloquean (G1) y quedan en la foto del takeoff para el Comité y el Directorio.                                        |
| `POST /api/projects/:id/formulario/importar`     | Participantes del expediente | Lee la versión vigente del PDF 01.01 (`formulario_entrega`) y propone `{ data, read, noFields, document }`. No guarda. 404 si no hay formulario cargado.                  |
| `GET /api/projects/:id/formulario/propietario`   | Participantes del expediente | `{ owner, complete }`. `owner` (datos personales §2) solo para el propietario, quien tramita y los departamentos que revisan; Administración y Gobernanza reciben `null`. |
| `PATCH /api/projects/:id/formulario/propietario` | Solo el propietario          | `{ nombres, apellidos, telefono?, correo?, documento? }` (teléfono o correo). Cambiarlos después de someter obliga a someter de nuevo.                                    |

## Comité de Diseño y Directorio — `api/src/routes/board.ts` (R2.3, migración 0060)

| Endpoint                                      | Quién                                    | Qué hace                                                                                                                                                       |
| --------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/projects/:id/comite`                | Participantes del expediente             | `{ phase, reviews, open, waitingDays }`: sesiones, recomendaciones y decisiones; días de espera desde la entrada al Comité (aviso a partir de 21).             |
| `GET /api/comite/agenda`                      | Quien vea los expedientes                | Expedientes en el Comité o en el Directorio con su próxima sesión, días de espera y recomendación del Comité. Sin datos personales.                            |
| `POST /api/projects/:id/comite/recomendacion` | Revisión Técnica del expediente o Admin. | `{ recommendation: favorable \| condicionada \| desfavorable, comment? }` (texto obligatorio salvo favorable). Pasa al Directorio.                             |
| `POST /api/projects/:id/directorio/decision`  | Administración General (Directorio, D1)  | `{ decision: aprobado \| devuelto, comment? }`. Aprobado: genera y publica la Carta de aprobación (PDF, simulación) y abre planos técnicos. 409 fuera de fase. |

## Fase 2: proyecto ejecutivo — `api/src/routes/phase2.ts` (R2.4, migración 0062)

| Endpoint                                  | Quién                             | Qué hace                                                                                                                                     |
| ----------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/projects/:id/areas-ejecutivas`  | Participantes del expediente      | `{ declared, baseline, thresholdPct }`: programa declarado, lo sometido en el anteproyecto y el umbral de coherencia.                        |
| `POST /api/projects/:id/areas-ejecutivas` | Quien tramita, en planos técnicos | `{ huella_m2, construccion_total_m2 }` → `{ declared, phase }`. Fuera del umbral, `accepted: false` y el expediente vuelve a anteproyecto.   |
| `GET /api/projects/:id/permisos`          | Participantes del expediente      | Checklist de permisos de instituciones (lista de `kb`) con su estado: `pendiente`, `presentado` (con constancia) o `no_aplica` (con motivo). |
| `PATCH /api/projects/:id/permisos/:clave` | Propietario (o Administración)    | `{ status, documentId?, note? }`. Presentado exige una constancia `permiso_institucional` del expediente; no aplica exige motivo.            |

## Juego ejecutivo sellado con QR — `api/src/routes/seal.ts` (R2.5, migración 0063)

| Endpoint                                 | Quién                        | Qué hace                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/document-versions/:id/sellado` | Participantes del expediente | PDF del plano vigente con el sello de Planificación y Diseño, la marca «SIMULACIÓN · NO VÁLIDO» y un QR a `{CDE_PUBLIC_URL}/verificar/{token}`. Solo planos publicados del juego ejecutivo en PDF, con los planos técnicos aprobados (409 si no; 409 si el archivo no coincide con su sha256 o está protegido). |
| `GET /api/verificar/:token`              | **Público, sin sesión**      | `SealVerification`: expediente, propiedad, sector, plano, versión, sha256, si sigue vigente (y cuál lo es) y la última licencia con su estado. Sin datos personales. 404 si el token no existe.                                                                                                                 |

`GET /api/documents/:id` devuelve además `sealable`: la versión vigente se puede descargar sellada.

## Registro de Obra 01.05 — `api/src/routes/works-registration.ts` (R3.1, migración 0064)

| Endpoint                                              | Quién                                | Qué hace                                                                                                                                                                                                       |
| ----------------------------------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/projects/:id/registro-obra`                 | Participantes del expediente         | `WorksRegistrationStatus`: datos, aceptaciones, comprobaciones, `missing` (lo que falta para la licencia), tasa de referencia (RD$), vigencia (meses) y enlace de la plataforma de contratistas.               |
| `PATCH /api/projects/:id/registro-obra`               | Contratista o propietario, en inicio | `{ workType, estimatedEndDate, contractorTaxId, contractorRepresentative, platformCode }`. Si algún dato cambia, las dos aceptaciones se anulan. 409 fuera de inicio de obra o con fecha pasada.               |
| `POST /api/projects/:id/registro-obra/aceptar`        | Propietario y contratista (cada uno) | Acepta los compromisos del 01.05. 409 si faltan los datos de la obra o del contratista.                                                                                                                        |
| `POST /api/projects/:id/registro-obra/comprobaciones` | Control de Obras                     | `{ check: no_objecion \| reunion_sitio \| induccion, on?, note? }`. La inducción solo si el contratista es nuevo.                                                                                              |
| `POST /api/projects/:id/registro-obra/licencia`       | Control de Obras                     | Emite la licencia de inicio de obra (12 meses) y abre la obra. 409 con la lista de lo que falta. Aprobar la solicitud `inicio_obra` del contratista hace lo mismo; la licencia de inicio ya no se crea a mano. |

## Mensura: puntos de control — `api/src/routes/survey.ts` (R3.2, migración 0065)

| Endpoint                            | Quién                            | Qué hace                                                                                                                                                            |
| ----------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/projects/:id/mensura`     | Participantes del expediente     | `SurveyStatus`: puntos (lista I9 + acceso vehicular) con su estado y última solicitud, primera fecha con antelación suficiente y lo que falta.                      |
| `POST /api/projects/:id/mensura`    | Contratista (o Control)          | `{ checkpoint, requestedFor, details }` (201). Con menos de 10 días hábiles, `short_notice: true` (aviso, no bloqueo). 409 si ya hay una abierta o está verificado. |
| `POST /api/mensura/:id/programar`   | Mensura del expediente           | `{ scheduledOn }`: crea la inspección topográfica y la actividad del calendario.                                                                                    |
| `POST /api/mensura/:id/reprogramar` | Mensura del expediente           | `{ scheduledOn, note? }`: cambia la fecha de una inspección programada (también la del calendario) y avisa al contratista y a Control de Obras (0072).              |
| `POST /api/mensura/:id/resultado`   | Mensura del expediente           | `{ result: conforme \| con_observaciones \| no_conforme, findings? }`. Observaciones obligatorias si no es conforme; 409 antes de la fecha programada.              |
| `POST /api/mensura/:id/escalar`     | Contratista                      | `{ note? }`: pide la autorización para proceder. 409 si aún está dentro del plazo.                                                                                  |
| `POST /api/mensura/:id/autorizar`   | Control de Obras                 | `{ note }`: autorización formal para proceder sin la inspección. Solo sobre una solicitud escalada.                                                                 |
| `GET /api/mensura/agenda`           | Mensura, Control, Administración | `{ items }`: solicitudes abiertas de los expedientes visibles, con el plazo en días hábiles.                                                                        |

## Vigencia, prórroga y estatus — `api/src/routes/license-validity.ts` (R3.3, migración 0066)

| Endpoint                                    | Quién                               | Qué hace                                                                                                                             |
| ------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/projects/:id/vigencia`            | Participantes del expediente        | `LicenseValidityStatus`: licencia vigente con días restantes, umbrales de aviso, máximo de prórroga y prórrogas pedidas.             |
| `POST /api/projects/:id/vigencia/prorroga`  | Contratista o propietario           | `{ until, reason, scheduleDocumentId }` (201). Antes del vencimiento, con cronograma nuevo, hasta 12 meses más. 409 si no se cumple. |
| `GET /api/prorrogas`                        | Participantes (Directorio: todas)   | `{ extensions }`: prórrogas pendientes visibles.                                                                                     |
| `POST /api/prorrogas/:id/decision`          | Directorio (Administración General) | `{ approve, note? }`. Rechazar exige nota. Aprobada, la licencia se extiende y los avisos se reinician.                              |
| `GET /api/estatus/propuestas?todas=1`       | Control de Obras, Gobernanza, Admin | `{ proposals }`: propuestas solar → villa (12 meses sin prórroga, 5 años desde la compra), sin datos del propietario.                |
| `POST /api/estatus/propuestas/:id/decision` | Control de Obras, Gobernanza, Admin | `{ accept, note? }`. Aceptar cambia el estatus del activo a villa (con su evento); descartar exige motivo.                           |

La revisión diaria (`app.run_daily_checks`) la ejecuta la API al arrancar y cada 6 horas (`api/src/jobs/daily-checks.ts`).

## Modificaciones con obra iniciada — `api/src/routes/modifications.ts` (R3.4, migración 0067)

| Endpoint                                | Quién                                          | Qué hace                                                                                                                                                                                                                                 |
| --------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/projects/:id/modificaciones`  | Participantes del expediente                   | `ModificationState`: si se puede pedir una modificación o pasar a trámite mayor, la abierta con sus planos y el historial.                                                                                                               |
| `POST /api/projects/:id/modificaciones` | Quien tramita, el propietario o el contratista | `{ reason }` (201). [0084] Desde el inicio de obra y con la obra activa, en trámites con planos; varias en paralelo (`open_list`). Habilita cargar nuevas versiones del juego ejecutivo; la carga indica `modificationId` si hay varias. |
| `POST /api/modificaciones/:id/retirar`  | Quien la pidió (o el propietario)              | Solo si no se cargó ningún plano.                                                                                                                                                                                                        |
| `POST /api/modificaciones/:id/rechazar` | Arquitectura                                   | `{ note }`. Las versiones en revisión vuelven al tramitador; en obra sigue valiendo lo aprobado.                                                                                                                                         |
| `POST /api/projects/:id/tramite-mayor`  | Quien tramita (o el propietario)               | `{ projectType: remodelacion \| anexo \| obra_nueva, reason }`. Solo desde un mantenimiento en inicio de obra o en obra; vuelve a anteproyecto.                                                                                          |

`POST /api/projects/:id/reviews` admite la etapa `modificacion` (con la obra activa y la modificación abierta); al aprobarse todo lo cargado, la modificación se cierra.

## Sanciones con catálogo — `api/src/routes/infractions.ts` (R3.5, migración 0068, ADR 0011)

| Endpoint                           | Quién            | Qué hace                                                                                                                                                             |
| ---------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/projects/:id/sanciones` | Control de Obras | `{ code, recipientId, quantity?, note? }` (201). Sanción emitida con monto de referencia (×2 si reincide), plazo de 5 días hábiles y estado `pendiente`. Sin cobros. |
| `POST /api/sanciones/:id/saldar`   | Control de Obras | `{ note? }`: registra que se pagó fuera del CDE. 409 si ya está saldada o no es del catálogo.                                                                        |

El listado sigue en `GET /api/projects/:id/enforcement-actions` (ahora con `infraction_code`, `occurrence`, `reference_amount_usd`, `payment_due` y `settlement`). `GET /api/kb/infracciones` trae `cde_note`. La revisión diaria marca «cargada a la cuenta de servicios» las vencidas.

## Paneles solares y mantenimiento — `api/src/routes/panels.ts` (R4.2/R4.3, migración 0070)

| Endpoint                                | Quién                        | Qué hace                                                                                                                                                      |
| --------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/projects/:id/paneles`         | Participantes del expediente | `PanelSpecStatus`: datos, si se puede editar, fecha de sometida, criterios con `cumple`/`aviso`/`falta_dato` y los límites (separación, antepecho).           |
| `PUT /api/projects/:id/paneles`         | Quien tramita                | `{ data, submit? }`: guarda la ficha en planos técnicos (o con una modificación abierta). Someter exige todos los datos (409 si falta); fuera de norma avisa. |
| `POST /api/projects/:id/alerta-alcance` | Control de Obras             | `{ note }` (201): el alcance excede el mantenimiento; la obra se paraliza y se pide el trámite mayor. 409 si no es un mantenimiento en obra.                  |

El Registro de Obra (`PATCH /api/projects/:id/registro-obra`) acepta `scopeDescription` en mantenimiento (vía de registro) y `POST …/registro-obra/comprobaciones` acepta el `check` `alcance` (Control de Obras, sin fecha).

## Asistentes de IA — `api/src/routes/ai.ts` (R5, migración 0074, ADR 0013)

Sin `ANTHROPIC_API_KEY` en el servidor la IA está apagada: el estado lo dice y las acciones responden 503. Tope diario: 429 sin llamar al modelo.

| Endpoint                                          | Quién                       | Qué hace                                                                                                                                                                                                                                            |
| ------------------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/document-versions/:id/renditions`       | Quien lee la versión        | `{ convertible, renditions: [{ kind, status, size_bytes, meta, error }] }`. DWG → `dxf`; IFC → `glb` y `bim`. Pide la conversión si falta (ADR 0014).                                                                                               |
| `GET /api/document-versions/:id/renditions/:kind` | Quien lee la versión        | El derivado listo (`image/vnd.dxf`, `model/gltf-binary` o `application/json`); 404 si no está listo.                                                                                                                                                |
| `GET /api/ia/estado`                              | Cualquier sesión            | `{ enabled, model, simulated, profile }`; `profile` = `{ key, label, audience, suggestions }` del asistente de su rol, o `null`.                                                                                                                    |
| `GET /api/projects/:id/ia/revision-takeoff`       | Participantes               | `{ enabled, can_request, latest }`. `latest` solo lo leen Arquitectura y Gobernanza.                                                                                                                                                                |
| `POST /api/projects/:id/ia/revision-takeoff`      | Arquitectura del expediente | Revisión asistida del Formulario y su takeoff con citas verificadas de `kb` (201). 409 sin formulario. No decide.                                                                                                                                   |
| `POST /api/asistente/mensajes`                    | Cualquier rol con asistente | `{ messages: [{ role, text }] }` (≤ 20, el último de la persona) → `{ reply, drafts, profile }`. El servidor elige el perfil por sus roles; herramientas con su identidad; las personas externas nunca reciben información interna. 403 sin perfil. |
| `GET /api/asistente/borradores`                   | Propietario                 | Sus borradores privados (nadie más los ve).                                                                                                                                                                                                         |
| `POST /api/asistente/borradores/:id/descartar`    | Propietario                 | Descarta un borrador suyo.                                                                                                                                                                                                                          |

## Analítica normativa — `api/src/routes/analytics.ts` (R4.5, migración 0073)

| Endpoint                       | Quién                               | Qué hace                                                                                                                                                                                   |
| ------------------------------ | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/analitica/normativa` | Administración General y Gobernanza | `NormativeAnalytics`: sanciones por sección del Manual §9 y estado de pago, cumplimiento por tipología (Mensura, sanciones, obras) y días Comité→Directorio. Solo agregados; 403 al resto. |

## Punto de villa y área anexa — `api/src/routes/boundary.ts` (R4.4, migración 0071)

| Endpoint                           | Quién                                                          | Qué hace                                                                                                                                             |
| ---------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/projects/:id/limites`    | Participantes del expediente                                   | `BoundaryStatus`: punto de villa o solar, si es obligatoria, si está confirmada, planos cargados, permisos (`can`), validación en curso e historial. |
| `POST /api/projects/:id/limites`   | Quien tramita, propietario, contratista, Arquitectura, Control | `{ note? }` (201): pide la validación; Mensura entra al expediente. 409 si ya hay una en curso o el expediente está en cierre.                       |
| `POST /api/limites/:id/limite`     | Mensura                                                        | `{ kind: huella·recuadro·linderos, note? }`: confirma el límite. 409 sin levantamiento; 400 si el tipo no corresponde a la propiedad.                |
| `POST /api/limites/:id/propuesta`  | Quien tramita, propietario o contratista                       | `{ outside, description? }`: somete la propuesta. 409 sin el plano existente y propuesto, o si falta describir lo que queda fuera.                   |
| `POST /api/limites/:id/evaluacion` | Arquitectura                                                   | `{ decision: procede·ajustes·area_anexa, note? }`. «Procede» emite la confirmación escrita; con algo fuera, 409.                                     |
| `POST /api/limites/:id/area-anexa` | Directorio (Administración General)                            | `{ decision: aprobada·no_posible, areaM2?, note }`. Aprobada: confirmación escrita con los m². No posible: vuelve a la propuesta.                    |
| `POST /api/limites/:id/retirar`    | Quien la pidió o Arquitectura                                  | `{ note? }`: retira la solicitud antes de someter la propuesta.                                                                                      |
| `GET /api/limites/anexas`          | Administración General                                         | Bandeja del Directorio: áreas anexas por decidir.                                                                                                    |

## Cierre de obra — `api/src/routes/closure.ts` (R4.1, migración 0069)

| Endpoint                                            | Quién                        | Qué hace                                                                                                                           |
| --------------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/projects/:id/cierre`                      | Participantes del expediente | `ClosureStatus`: fase, escombros, cierre, si pide as built, si el activo pasará a villa y lo que falta.                            |
| `POST /api/projects/:id/cierre`                     | Contratista o quien tramita  | Pide el cierre (201): el expediente pasa de obra activa a «cierre». 409 con una modificación abierta.                              |
| `POST /api/projects/:id/cierre/escombros`           | Control de Obras             | `{ on, note? }`: inspección de retiro de escombros y provisionales (hoy o antes).                                                  |
| `POST /api/projects/:id/cierre/cerrar`              | Control de Obras             | [0084] Solo con el certificado emitido (lo llama la emisión). 409 si no.                                                           |
| `PUT /api/projects/:id/cierre/verificacion`         | Control de Obras             | [0084] `{ inspectedOn?, note?, items: [{ key, result?, note? }] }`: borrador de la verificación de 11 puntos de la ronda en curso. |
| `POST /api/projects/:id/cierre/verificacion/firmar` | Control de Obras (inspector) | Firma: todo conforme → espera al jefe; algo no conforme → lista de pendientes y nueva ronda.                                       |
| `POST /api/projects/:id/cierre/certificado`         | Jefe de Control de Obras     | `{ note? }`: emite el Certificado de Terminación (`CT-AAAA-NNNN`) y archiva el expediente.                                         |
| `GET /api/projects/:id/cierre/certificado.pdf`      | Participantes del expediente | PDF del certificado con QR (solo la propiedad, sin el propietario).                                                                |
| `GET /api/verificar/certificado/:token`             | Público, sin sesión          | Verificación del QR del certificado. 404 si no existe.                                                                             |

## Encargos y carta de autorización — `api/src/routes/assignments.ts` (migración 0085, ADR 0018)

`POST /api/projects` acepta en `architectEmail` el correo de un arquitecto **o** de un contratista activo: abrir el proyecto ya es la autorización (evidencia `cde`, alcance «todo»). Sobre un solar sin construir solo admite `obra_nueva` o `mantenimiento` (limpieza); si no, 409.

| Endpoint                                       | Quién                                      | Qué hace                                                                                                                 |
| ---------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/encargos`                            | Arquitecto o contratista                   | `{ items: PendingAssignment[] }`: encargos que le dieron al abrir un proyecto y esperan su aceptación.                   |
| `GET /api/projects/:id/encargo`                | Participantes o el profesional del encargo | `AssignmentStatus`: si hay carta generada, su estado y si quien pregunta tiene que aceptarlo.                            |
| `POST /api/projects/:id/encargo/aceptar`       | El profesional del encargo                 | `{ license? }`: la autorización queda vigente y el expediente avanza. 404 si no tiene un encargo pendiente.              |
| `POST /api/projects/:id/encargo/rechazar`      | El profesional del encargo                 | `{ note? }`: sale del expediente; se avisa al propietario.                                                               |
| `GET /api/projects/:id/autorizacion/carta.pdf` | Participantes o el profesional del encargo | Carta de autorización generada con los datos de la apertura (sin el nombre del propietario para Administración General). |

La solicitud de apertura (`POST /api/contractor-project-requests`) también la hace el arquitecto, para un propietario que no usa el CDE.

## Espacios documentales — `api/src/routes/slots.ts` (migración 0086, ADR 0019)

Cada documento esperado de anteproyecto y planos técnicos tiene su espacio. Se revisa y se sella el PDF; el DWG es solo para verificación y cruce.

| Endpoint                                               | Quién                            | Qué hace                                                                                                                                         |
| ------------------------------------------------------ | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/projects/:id/slots`                          | Participantes                    | `ProjectSlots`: cada espacio con su estado y sus documentos, qué falta para aprobar la etapa en curso y qué puede hacer quien consulta.          |
| `POST /api/projects/:id/slot-files/:key`               | Quien puede cargar esa categoría | Multipart (`file`, `instanceId?`, `submit?`, `modificationId?`). Si el espacio ya tiene documento, crea la versión siguiente. Otro formato: 409. |
| `POST /api/projects/:id/slots/:stage/:sheet/no-aplica` | Quien tramita                    | `{ reason }`: marca un espacio condicional como «no aplica». 409 si es obligatorio o ya tiene archivos.                                          |
| `POST /api/projects/:id/slots/:stage/:sheet/aplica`    | Quien tramita o Arquitectura     | `{ reason? }` (obligatorio para Arquitectura): deshace el «no aplica».                                                                           |
| `POST /api/projects/:id/slots/:stage/niveles`          | Quien puede cargar los planos    | `{ label }`: «Añadir otro nivel», con su PDF y su DWG obligatorios. 201 con `{ level }`.                                                         |
| `POST /api/slot-levels/:id/quitar`                     | Quien puede cargar los planos    | Quita un nivel añadido vacío; con archivos, 409.                                                                                                 |

La carga por categoría (`POST /api/projects/:id/documents`) sigue igual y además coloca el documento en el espacio que le toca por categoría, formato y título.

## Solicitudes del expediente abierto — `api/src/routes/solicitudes.ts` (migración 0084, ADR 0017)

Una propiedad admite un solo expediente abierto: `POST /api/projects` responde 409 si ya hay uno. Dentro de él, todo se pide aquí.

| Endpoint                             | Quién                                                   | Qué hace                                                                                                                                                                                                                          |
| ------------------------------------ | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/projects/:id/solicitudes`  | Participantes del expediente                            | `ProjectSolicitudes`: el rol de quien pregunta, el menú (con motivo si no aplica), las propuestas y las solicitudes.                                                                                                              |
| `POST /api/projects/:id/propuestas`  | Propietario o contratista                               | `{ description }` (201): propuesta de cambio; va directo a Arquitectura.                                                                                                                                                          |
| `POST /api/propuestas/:id/decision`  | Arquitectura                                            | `{ accept, note? }`; rechazar exige nota. Aceptada con la obra iniciada, abre una modificación.                                                                                                                                   |
| `POST /api/propuestas/:id/retirar`   | Quien la propuso                                        | Solo si no está decidida.                                                                                                                                                                                                         |
| `POST /api/projects/:id/solicitudes` | Propietario, arquitecto o contratista                   | `{ type: fuera_horario \| equipo_pesado \| reunion \| otra, department?, subject, details, dateFrom?, dateTo?, timeFrom?, timeTo? }` (201). Fuera de horario y equipo pesado: desde el inicio de obra hasta el cierre, con fecha. |
| `POST /api/solicitudes/:id/decision` | Control de Obras o Arquitectura (según el departamento) | `{ approve, note?, scheduledAt? }`; una reunión aprobada exige fecha y hora y queda en el calendario.                                                                                                                             |
| `POST /api/solicitudes/:id/cancelar` | Quien la pidió                                          | Solo si no está decidida.                                                                                                                                                                                                         |
| `GET /api/solicitudes/bandeja`       | Arquitectura, Control de Obras                          | Lo pendiente que decide el departamento de quien pregunta.                                                                                                                                                                        |
