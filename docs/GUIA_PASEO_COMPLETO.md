# Guía del paseo completo: del solar vacío al cierre de la obra

Para probar en local, a mano y perfil por perfil, todo el flujo del expediente. Sigue el mismo orden que la prueba automática del recorrido (`e2e/prd-flow.spec.ts`), que pasa completa.

## Antes de empezar

- La app en http://localhost:3000 (`npm run dev:api` y `npm run dev:web`), con la base al día (`npm run db:migrate`).
- Se cambia de perfil con el selector de la barra superior.
- Usa un solar libre del seed: **DEMO-LOTE-006** (también hay del 007 al 010).
- Ten a mano PDF y DWG (o DXF) de prueba: cada plano pide su PDF (el que se sella) y su DWG (para cruce).
- Dónde está cada cosa en el expediente:
  - **Visor de Planos y Documentos** (arriba): Planos y Documentación, versiones y comentarios bajo el plano, y la columna derecha (Comentar | Dictamen | Detalles).
  - **Pestañas** debajo del visor: Trámite, Agenda y supervisión, Reportes e incidencias e Historial. Cada perfil ve solo las suyas; el propietario, Visor y Trámite.

## 1. Propietario abre el expediente

1. **Propietario** → Mis Propiedades → DEMO-LOTE-006 → «Iniciar proyecto en esta propiedad».
2. Tipo «Obra nueva» (un solar solo admite obra nueva o limpieza) y correo del arquitecto `architect.demo@costasur.com` → «Abrir expediente». No se escribe nombre del proyecto: el expediente se llama como el solar o la villa.
3. **Debes ver:** el expediente abierto con el nombre de la propiedad; abrirlo ya autoriza al arquitecto.

## 2. Arquitecto acepta y carga el anteproyecto

1. **Arquitecto** → portada → «Encargos por aceptar» → «Aceptar el encargo» → abre el expediente (fase Anteproyecto).
2. **Visor → Planos:** carga cada espacio desde su tarjeta punteada (PDF y DWG), o «no aplica» con motivo en los condicionales.
3. **Debes ver:** «Todo cargado: queda la revisión» y cada plano con su «v1».

## 3. Departamento de Arquitectura revisa: comenta y devuelve

1. **Dpto. de Arquitectura** → Proyectos → el expediente → **Visor**, PDF de la planta.
2. **Comentar:** elige una herramienta en la barra de la lámina, marca un punto, escribe y «Publicar». El comentario queda **debajo del plano**, numerado igual que la marca, con su captura.
3. **Dictamen:** «Devolver» con comentario.
4. **Debes ver:** el dictamen en la pestaña **Historial** («Dictámenes registrados»).

## 4. Arquitecto responde, sube la v2 y Arquitectura aprueba

1. **Arquitecto** → Visor → la planta: abre «Comentarios» debajo del plano y **responde** (Enter). No tiene herramientas para marcar: nadie modifica un plano.
2. **«+ v2»** en la tira de versiones bajo el plano: la v1 queda opaca, la v2 en verde y en la esquina de la lámina.
3. Sube también el DWG al día (si no, aparece «desactualizado»).
4. **Dpto. de Arquitectura** → aprueba la v2 (y el resto de láminas) → pasa al **Comité de Diseño**.

## 5. Comité y Directorio

1. **Dpto. de Arquitectura** → pestaña **Trámite** → «Comité y Directorio» → recomendación «Favorable».
2. **Administración General** → portada → «Agenda del Comité y el Directorio» → el expediente → **Trámite** → «Decisión del Directorio»: «Aprobado».
3. **Debes ver:** la **Carta de aprobación del Directorio** en **Visor → Documentación** (arquitecto y propietario; el contratista, cuando esté autorizado).

## 6. Planos técnicos: carga, disciplinas y sello

1. **Arquitecto** → Visor: carga los planos técnicos (PDF y DWG). En **Trámite** → «Programa de áreas» → «Declarar programa de áreas».
2. **Eléctrica**, **Hidrosanitaria** y **Paisajismo** → su plano en el Visor → **Dictamen** «Favorable» (pueden comentar antes).
3. **Dpto. de Arquitectura** → aprueba y **sella** el último plano → la fase pasa a **Inicio de obra**.

## 7. Propietario autoriza al contratista

1. **Propietario** → el expediente → **Trámite** → «Autorizar contratista» con `contractor.demo@costasur.com`.
2. **Debes ver:** el propietario ve los planos y su estado, **sin comentarios ni respuestas** de la revisión.

## 8. Contratista: Registro de Obra e inicio

1. **Contratista** → Mis Proyectos → el expediente.
2. **Trámite** → «Registro de Obra»: datos, comprobante de la tasa, cronograma y «Acepto el Registro de Obra».
3. **Agenda y supervisión** → «Solicitar Inicio de Obra».
4. **Visor → Documentación:** ya ve la carta del Directorio y los formularios.
5. **Propietario** → **Trámite** → «Registro de Obra» → «Acepto el Registro de Obra».

## 9. Control de Obras aprueba el inicio

1. **Control de Obras** → Proyectos → el expediente → **Trámite** → «Registro de Obra»: «No objeción interna» y «Reunión de inicio en sitio».
2. En **Trámite** → «Solicitudes de contratistas» → «Aprobar e iniciar obra».
3. **Debes ver:** la fase **Obra activa**.

## 10. Obra activa: bitácora, Mensura y prórroga

1. **Contratista** → **Agenda y supervisión** → «Añadir a Bitácora». La entrada se ve en **Historial**.
2. **Contratista** → **Agenda y supervisión** → «Puntos de control de Mensura» → solicitar el replanteo.
3. **Mensura** → el expediente → **Agenda y supervisión** → «Programar» y «Registrar resultado».
4. **Contratista** → **Agenda y supervisión** → «Vigencia de la licencia» → «Pedir prórroga» con cronograma nuevo. **Administración General** → portada → «Prórrogas de licencia» → «Aprobar».
5. **Propietario** → **Trámite** → «Siguiente paso»: la fase y lo que sigue, sin porcentajes de avance.

## 11. Modificación con la obra activa

1. **Arquitecto** (o el **contratista**) → **Trámite** → «Modificaciones del proyecto» → «Solicitar modificación».
2. **Visor:** en el plano aprobado aparece **«+ v»** bajo el plano (y «Cargar una versión nueva» en la lista). Ahora también para el **contratista**.
3. **Dpto. de Arquitectura** → revisa y aprueba la versión nueva → la modificación queda «Aprobada» (en su **Trámite**).

## 12. Control de Obras sanciona

1. **Control de Obras** → **Reportes e incidencias** → «Sanciones» → «Registrar infracción» (catálogo) → «Registrar pago».
2. **Debes ver:** la sanción «Saldada».

## 13. Cierre de la obra

1. **Contratista** → **Trámite** → «Cierre de obra» → «Solicitar cierre de obra». Ahí mismo carga el **acta de terminación** y el **as built**, si la lista los pide.
2. **Control de Obras** → **Trámite** → «Cierre de obra» → «Registrar inspección de escombros».
3. Completa lo que pida la lista «Otros pendientes del cierre», por ejemplo los puntos de control de Mensura que falten (paso 10.3), hasta ver «Listo para cerrar».
4. **Control de Obras** → «Certificado de Terminación de Obra»:
   - verifica los 11 puntos (lo que el CDE ya sabe sale precargado);
   - firma el inspector;
   - se emite el certificado (PDF con QR).
5. **Debes ver:** el expediente archivado y, si era un solar con obra nueva, el activo convertido en villa.

## Qué comprobar en cada perfil, además del flujo

- **Quién marca:** solo Costasur (Arquitectura, las disciplinas, Control de Obras, Mensura, Seguridad y Legal) tiene «Comentar» y herramientas en la lámina. El arquitecto y el contratista responden debajo del plano. El propietario no ve los comentarios.
- **Versiones:** las anteriores se ven opacas y como solo consulta («Versión anterior · Ver vN»).
- **Documentación:** cartas y aprobaciones, formularios, otros documentos, comunicaciones y lo que se emitirá más adelante.
- **Pestañas:** cada una carga al abrirla, y al volver al Visor el plano sigue donde estaba.
