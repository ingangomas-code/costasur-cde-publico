# ADR 0021 — Comentarios bajo el plano: solo Costasur marca; arquitecto y contratista responden; el propietario no los ve

- **Estado:** Aceptada (30/11/2026). Decisiones del autor, con maqueta aprobada.
- **Implementación:**
  - Base de datos: `0091_comentarios_bajo_el_plano.sql`.
  - API: `api/src/routes/annotations.ts` (hilos y respuestas) y `api/src/routes/correspondence.ts` (formularios en Documentación).
  - Web: `web/src/features/workspace/` (`VersionStrip`, `CommentThreads`, `CommentComposer`, `DocumentCanvas`, `ReviewSidebar`, `CostasurList`, `CostasurDetails`) y `web/src/features/documents/pdf/PdfViewer.tsx`.
  - Pruebas: `db/tests/comentarios.test.mjs`, `api/test/annotations.test.ts`, `api/test/correspondence.test.ts`, `web/src/features/workspace/comments.test.tsx` y `e2e/comentarios.spec.ts`.

## Contexto

- Cualquier miembro interno del expediente podía anotar un plano, incluidos el arquitecto y el contratista. Los comentarios vivían en la columna derecha y las versiones en otra pestaña.
- El autor pide un visor que lo reúna todo y una interfaz más simple:
  - Nadie modifica un plano.
  - Costasur comenta.
  - Quien tramita y quien construye responden.

## Decisión

1. **Nadie modifica un plano: cambia solo con una versión nueva.**
   - Debajo del documento va la tira de versiones: las anteriores opacas y la vigente en verde.
   - En la esquina de la lámina se ve la versión que se está mirando: verde si es la vigente, gris si es anterior.
   - Una versión anterior se ve atenuada, con el aviso «Versión anterior · solo consulta».
   - Quien tramita somete la versión siguiente desde «+ v3».
2. **Solo Costasur marca y comenta** (Revisión Técnica, los departamentos, Control de Obras… y Administración en la base).
   - La base lo exige con `app.comments_as_costasur` en la política de inserción de `document_annotations`.
   - El propietario, el arquitecto y el contratista no anotan.
3. **El arquitecto y el contratista responden.**
   - Las respuestas van en `document_annotation_replies`. Solo se responde un comentario abierto que se ve.
   - Una respuesta no se edita ni se borra.
4. **Los comentarios van plegados debajo de cada plano o documento.**
   - Primero los de la versión que se ve; luego los de otras versiones.
   - Cada uno lleva su número (el mismo que en la lámina), sus respuestas y la captura de la zona marcada.
   - La captura se pinta de la propia versión: como una versión nunca cambia, no se guarda aparte.
   - La columna derecha queda solo para escribir y marcar («Comentar»), dictaminar («Dictamen») y ver los «Detalles».
   - Quien no marca la ve plegada al entrar.
5. **El propietario ve los planos y su estado, no la conversación de la revisión** (decisión del autor, 30/11/2026: si lo ve todo, entorpece el trámite).
   - Lo que comenta Costasur se publica para los miembros del expediente (`project_members`): el arquitecto y el contratista lo leen y lo responden; el propietario no.
   - La base no le deja leer ninguna respuesta, ni de un comentario publicado de antes.
   - En el visor no ve el bloque de comentarios ni las marcas. Sigue viendo las versiones, el estado y su Documentación.
   - Esto corrige la maqueta v3, donde el propietario leía los comentarios.
6. **Firma por área o papel** (`app.participant_label`): «Control de Obras», «Arquitecto», «Contratista»… Nunca con datos de la persona.
7. **Documentación del expediente.** Reúne cartas y aprobaciones, formularios (autorización, Entrega 01.01, inicio de obra, Registro de Obra), comunicaciones y lo que se emitirá más adelante.
   - Los comentarios de los planos no forman un grupo: viven con cada plano.
   - El contratista lo ve desde que se aprueba su autorización (con la RLS de documentos).

## Consecuencias

- Las pruebas que anotaban como arquitecto o contratista ahora esperan un rechazo. La matriz de acceso incluye la tabla de respuestas.
- La fila de la rejilla del visor es fija (`minmax(0,1fr)`): el centro se desplaza por dentro con los comentarios debajo del plano.
- **Pestañas del expediente (30/11/2026):** lo que estaba debajo del visor va en pestañas (`ExpedienteTabs`). Son las mismas para todos y cada perfil ve solo las suyas:
  - **Visor de Planos y Documentos**, Trámite, Agenda y supervisión, Reportes e incidencias e Historial.
  - Cada pestaña carga la primera vez que se abre. El visor no se desmonta al cambiar de pestaña.
  - El propietario tiene solo Visor y Trámite.
  - Se retiran las listas que repetían el visor (documentos del propietario y del contratista, «Expediente General» y «Planos y Visor» de Control de Obras).
  - Para no perder nada de lo que cada uno veía, Documentación suma **«Otros documentos»**: lo que no está en un espacio, no emitió Costasur y no es un formulario (reportes, fotos, planos anteriores a los espacios), con la RLS de documentos.
  - Sin espacios documentales (otros tipos de trámite), la página queda como antes.
