# ADR 0010 — El CDE es de revisión e inspección, no de seguimiento de obra

- **Estado:** aceptada (decisión del autor, 21/11/2026)
- **Ámbito:** panel de Administración General, Control de Obras, dashboards, ficha del propietario y del contratista; migración 0054

## Contexto

El MVP heredó la lógica del CDE de una constructora: avance físico por expediente, «Curva S», bitácora con porcentajes, «operación física». El autor aclaró qué hace Costasur con su CDE:

- **Arquitectura** revisa y aprueba los proyectos en la fase preliminar (anteproyecto y planos técnicos), con el Comité y el Directorio.
- **Control de Obras** (el departamento conserva su nombre) son los inspectores: verifican que la obra cumpla la normativa, que no se pase de los linderos, los retiros, las alturas y el NPT.
- **Administración General** supervisa los expedientes de las villas y el trabajo de los departamentos: qué está pendiente, qué está atrasado y quién lo tiene. No ve nombres ni correos de propietarios.

## Decisión

- El CDE no mide avance de obra. Ninguna pantalla muestra «avance físico», «Curva S» ni «operación física». La bitácora es un registro de visitas, sin porcentajes.
- **Los dashboards y KPI no se eliminan:** cambian lo que miden. Control de Obras medirá los indicadores que su jefe lleva hoy en Excel (cobertura de inspección, cumplimiento de hitos, hallazgos, índice de contratistas, cartel de obra, visitas contra meta, solicitudes, carga y capacidad, asignación y ruta de supervisores); Arquitectura, procesos y planos. No se implementan hasta confirmar las fórmulas.
- **Supervisión de departamentos** (migración 0054): `project_reviewers` (responsable de un expediente en cada departamento), plazos en días hábiles en `kb.settings` (`plazos`: revisión documental 10, inspección 10, solicitud del contratista 5; provisionales y ajustables), `app.department_workload()` (trabajos pendientes con responsable y atraso) y `app.department_throughput(días)` (trabajo hecho y tiempo medio de respuesta). Solo Administración General: es el jefe de todos los departamentos; Gobernanza gestiona usuarios y no supervisa. Solo cuentan como trabajo pendiente las categorías documentales que llevan dictamen; reportes, fotografías e informes de inspección compartidos no son trabajo atrasado de nadie.
  - Una revisión está atrasada si el documento lleva más días hábiles sometido que el plazo.
  - Una inspección solicitada, si pasan 10 días hábiles sin programarla (Manual 2026 §6); una programada, si pasó su fecha sin hacerse.
- **Jefe de departamento** (`departments.head_id`, migración 0055): lo nombra Administración General. El jefe de Control de Obras ve el departamento completo, su equipo de supervisores (cada uno con sus cifras), el ICC de todos los contratistas y la propuesta de asignación de obras; cada supervisor ve el mismo panel limitado a sus obras. El ICC usa una fórmula provisional del CDE hasta tener la del departamento.
- **Portada de Administración General**: totales, carga por departamento (a tiempo y atrasado), expedientes por fase, personas con trabajo atrasado y la lista completa de trabajos atrasados (paginada en pantalla). La ficha de un expediente para Administración muestra responsables, trabajo pendiente y dictámenes e inspecciones hechos. El mapa queda en `/admin/mapa`.

## Consecuencias

- Las columnas `projects.progress_percent` y `logbook_entries.progress_percent`, el trigger que las sincroniza y las métricas de avance siguen en la base por compatibilidad; su retirada se decide aparte (sin borrar datos).
- El checklist de cumplimiento por inspección (cumple / no cumple / observación, con incumplimiento que abre incidencia o sanción) queda para R3.
- Los plazos deben validarse con Costasur; se cambian en los datos de la normativa sin tocar código.

## Alternativas descartadas

- **Seguir midiendo avance físico «solo informativo»:** confunde el propósito del CDE ante Costasur.
- **Calcular atrasos en la web:** las reglas viven en la base, como el resto de los gates.
