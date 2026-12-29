# ADR 0017 — Un expediente abierto por propiedad, «Solicitudes» y Certificado de Terminación de Obra

- **Estado:** Aceptada (28/11/2026). Decisiones del autor.
- **Implementación:**
  - Base de datos: migración `0084_solicitudes_y_certificado.sql`.
  - API: `api/src/routes/solicitudes.ts`, `api/src/routes/closure.ts` y `api/src/lib/certificate-pdf.ts`.
  - Web: `web/src/features/solicitudes/`, `web/src/features/closure/CertificatePanel.tsx` y `web/src/pages/public/VerifyCertificatePage.tsx`.

## Contexto

- Una villa con la obra activa ofrecía «Iniciar proyecto en esta propiedad»: se podía abrir otro trámite (remodelación, anexo, paneles) sobre una propiedad con un expediente en curso. Solo se impedía una segunda obra nueva (0078).
- En una obra abierta siempre hay cambios, ampliaciones y permisos. El CDE los tenía repartidos y escondidos: la modificación (R3.4) solo con la obra activa, solo para quien tramita y una a la vez; el área anexa en su tarjeta; nada para pedir trabajar fuera de horario, meter equipo pesado o reunirse con un departamento.
- Hay arquitectos que someten y desaparecen: el contratista, con su equipo, tiene que poder pedir cambios.
- El cierre de obra (R4.1) terminaba con un botón de Control de Obras. Costasur no emitía ningún documento que certificara que la obra cumple con lo sometido.
- Desde 2021 las obras no trabajan los sábados (el Convenio 2013 permitía de 8 a 12), pero el equipo de Costasur sí trabaja: los plazos de los departamentos deben contarlos.

## Decisión

1. **Un solo expediente abierto por propiedad**, de cualquier tipo, impuesto en la base de datos (`internal.projects_one_new_build`). Abierto es todo lo que no está archivado; el cierre de obra cuenta como abierto hasta emitir el certificado.
2. **Menú «+ Solicitudes»** del expediente abierto, para el propietario, el arquitecto y el contratista. Las reglas viven en `app.project_solicitudes`: lo que no aplica sale desactivado con el motivo, nada se oculta.
   - Antes de la obra, un cambio es una nueva versión del plano en la revisión normal.
   - Desde «planos aprobados, esperando inicio» y con la obra activa, un cambio es una **modificación**. Puede haber varias en paralelo y también las pide el contratista, que además carga sus planos. Con varias abiertas, la carga indica a cuál va (`modificationId`).
   - **Propuestas de cambio** (`change_proposals`) del propietario o del contratista: van directo a Arquitectura. El arquitecto del expediente las ve, pero no decide. Aceptada con la obra iniciada, abre una modificación.
   - **Solicitudes del expediente** (`project_requests`): fuera de horario, equipo pesado, reunión con Arquitectura o Control de Obras, y otra. La reunión aceptada queda en el calendario del expediente.
   - Área anexa, prórroga e inspecciones conservan su flujo; el menú lleva a él.
3. **Certificado de Terminación de Obra** (`closure_verifications`):
   - Control de Obras compara la propiedad con lo sometido y verifica 11 puntos; lo que el CDE ya sabe se precarga.
   - Firma el inspector. Si algo no es conforme, sale la lista de pendientes y se abre otra ronda.
   - Emite el **jefe de Control de Obras**: número `CT-AAAA-NNNN`, PDF con QR de verificación pública y archivo del expediente (`app.close_works` exige el certificado).
   - El certificado lleva **solo la propiedad**, nunca al propietario (ADR 0012).
4. **Calendarios:** el de obra sigue de lunes a viernes. Para los plazos de los departamentos, el sábado cuenta como medio día (`internal.office_days`); `internal.business_days` redondea hacia abajo.

## Consecuencias

- Para corregir un trámite abierto por error se desiste antes de la obra (0078); con la obra iniciada, todo pasa por «Solicitudes».
- Las pruebas que abrían varios trámites sobre el lote demo usan `freeOwnerLot`, que libera los de la prueba o toma otra propiedad libre del propietario demo.
- En la demo, el Control de Obras Demo es también jefe del departamento: firma como inspector y como jefe. Con personas distintas, cada una firma lo suyo.
- Los 11 puntos están en `internal.closure_checklist()` y se pueden ajustar con Costasur sin tocar la interfaz.
- Una solicitud de fuera de horario aprobada queda registrada en el expediente. Que la inspección o la sanción de horario la consulten queda pendiente.
