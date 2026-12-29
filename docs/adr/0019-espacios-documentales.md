# ADR 0019 — Espacios documentales: cargas por espacio; se sella el PDF y el DWG es para cruce

- **Estado:** Aceptada (28/11/2026). Decisiones del autor.
- **Implementación:**
  - Base de datos: migraciones `0086_espacios_documentales.sql` (espacios) y `0087_requisitos_por_espacio.sql` (requisitos de etapa y sello).
  - API: `api/src/routes/slots.ts` y la carga por espacio en `api/src/routes/documents.ts`.
  - Web: `web/src/features/workspace/` (visor de tres columnas en el portal del arquitecto).
  - Tipos compartidos: `shared/src/espacios.ts`.

## Contexto

- La lista de hojas que pide cada trámite vivía solo en la web (`plans.ts`), y la web reconocía cada plano por su título. Si cambiaba el título, la hoja aparecía vacía.
- La base de datos exigía categorías (`stage_requirements`): no distinguía el PDF del DWG ni el 1er nivel del 2do.
- El autor quiere **cargas inteligentes, no cargas generales**: un espacio por documento esperado, y que siempre se sepa qué hay y qué falta.

## Decisión

1. **Catálogo de espacios** (`document_slots`). Cada fila es un espacio, con:
   - etapa, grupo (Documentos principales, Planos arquitectónicos, Planos de ingenierías, Archivos adicionales) y hoja;
   - formato (PDF, DWG, IFC o imagen) y categoría;
   - regla: obligatorio, «si aplica» (condicional) u opcional, también por tipo de trámite.
2. **Cada plano tiene dos espacios, PDF y DWG, los dos obligatorios para aprobar.**
   - **Se revisa, se anota y se sella el PDF.**
   - **El DWG es solo para verificación y cruce:** no se revisa ni se sella. Debe estar cargado y al día: «desactualizado» si el PDF va por una versión más nueva.
   - Se carga en cualquier orden. Lo incompleto frena la aprobación, no la carga.
3. **Cada documento queda en su espacio** (`documents.slot_key`).
   - Una segunda carga en el mismo espacio es una versión nueva.
   - La carga de siempre (por categoría) se coloca sola por categoría, formato y título, así la pantalla actual sigue funcionando.
4. **«No aplica»** en los espacios condicionales (2do nivel, sótano, climatización…).
   - Lo marca quien tramita, con el motivo, y Arquitectura puede deshacerlo.
   - Queda en el historial del expediente.
5. **«Añadir otro nivel»:** un nivel más con su PDF y su DWG obligatorios. Se quita solo mientras está vacío.
6. **Sin efecto hacia atrás:** lo que faltó en una etapa ya cerrada aparece como «no exigido», no como «falta».
7. **«Catastral»** es el levantamiento de linderos de Mensura. Es obligatorio en un punto de villa, como en 0081.

## Consecuencias

- **`app.project_slots`** devuelve, en una sola consulta, lo que dibuja la columna izquierda del visor: cada espacio con su estado y sus documentos, qué falta para aprobar y qué puede hacer quien consulta. El propietario ve el estado, no los documentos internos.
- El DWG no cuenta en `stage_missing` como pendiente de revisión ni como el documento que cumple un requisito. Un trigger impide revisarlo.
- **Desde 0087 la aprobación se rige por los espacios:**
  - para cerrar anteproyecto o planos técnicos hace falta cada espacio obligatorio, y cada «si aplica» cargado o marcado «no aplica»; `stage_requirements` queda solo como histórico;
  - Arquitectura sella el PDF solo con el DWG de su hoja cargado y al día (trigger sobre `document_versions`);
  - «al día» se mide por número de versión: el DWG no puede ir por detrás del PDF (decisión del autor, 29/11/2026, tras la auditoría). Un DWG corregido varias veces antes de subir el PDF nuevo cuenta como al día. Comprobar que el DWG corresponde de verdad al PDF queda para la verificación con IA;
  - sale el «anteproyecto completo» en un solo PDF: ya no cubre las demás hojas;
  - el DWG de cruce queda compartido con el equipo pero nunca «sometido a revisión»: no avisa ni cuenta en las bandejas de los departamentos, y una modificación en obra se cierra con sus PDF aprobados.
- **CDE-DEMO-002** trae en el seed un DXF de cruce por plano, elevaciones y secciones selladas, y «no aplica» en 2do nivel, sótano y climatización, así el paso 5 de la demo sigue funcionando. Su anteproyecto (anterior a 0087) se carga como historia.
- **El visor (`ExpedienteWorkspace`) tiene tres columnas** que se pliegan y nunca se apilan encima del plano.
- **Desde el 29/11 es el mismo visor para todos los perfiles,** sobre la misma base y los mismos espacios; solo cambia el rol (`audience`).
  - Va arriba al entrar al expediente, bajo la ruta, con lo demás debajo.
  - Lo que cada quien puede cargar, marcar o añadir lo decide la base (`can_upload`, `can_waive`…).
  - **Revisión Técnica y los departamentos:** dictaminan desde la columna derecha. Cada departamento solo dictamina los planos de su especialidad y abre primero el suyo pendiente.
  - **Propietario y contratista:** no ven los dictámenes. El propietario tampoco anota, y no recibe los motivos internos de devolución (0089).
  - **Administración General:** consulta sin cargar ni anotar.
  - **Control de Obras, Mensura y Seguridad:** consultan y marcan.
  - **Lo que no es un plano** (la carta de autorización, los documentos de Legal): sigue en su panel, debajo del visor.
  - **Tipos sin espacios** (demolición, paisajismo, limpieza): conservan su vista.
- En la base en uso, 133 documentos quedaron en su espacio; no se borró nada. Lo que no encaja sale aparte (`unassigned`).
- La verificación con IA (alturas, cruce entre PDF y DWG) queda para después.
- **Desde el 30/11 se llama Visor de Planos y Documentos**.
  - **Barra propia:** el nombre del visor y el código del expediente; un switch **Planos / Documentación**; a la derecha, el documento abierto con su estado, la flecha de descarga y la pantalla completa.
  - **Documentación (0090):** lo que Costasur emitió (cartas, licencias, informes; los registró alguien con un rol de Costasur, con la RLS de documentos) y los avisos de Costasur al usuario sobre ese expediente. Un aviso queda leído solo cuando se abre. Para los trámites con licencia, anuncia la licencia mientras no exista.
  - **Columnas:** se pliegan con la flechita redonda sobre su borde, la misma del menú principal.
  - **Herramientas:** solo iconos, en una barra flotante sobre la lámina con la página (si hay más de una) y el zoom. El nombre aparece al pasar el puntero (`TooltipLayer`, para todos los `IconButton` de la app).
  - **Descarga:** sobre el propio documento y sobre su fila, al pasar el puntero.
- **Desde 0088** solo se carga en los espacios de la etapa en curso, y un DWG de cruce nunca queda sometido, tampoco al someter un borrador.
