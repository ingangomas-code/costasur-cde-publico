# ADR 0016 — Solo Arquitectura y Diseño sella los planos

- **Estado:** Aceptada (25/11/2026). Decisión del autor tras revisar el panel del arquitecto.
- **Implementación:** migración `0083_sello_arquitectura.sql`; en la web, `ReviewIndicators` (sello y dictamen) en la hoja, en la lista del revisor y en el visor.

## Contexto

- Hasta ahora Electricidad, Hidrosanitaria y Paisajismo aprobaban su plano, y con eso el plano quedaba «Aprobado» (publicado) sin pasar por Arquitectura. Revisión Técnica no podía aprobarlo en su lugar.
- En Costasur no funciona así. Los planos pasan por las revisiones técnicas de los departamentos, pero el sello solo lo pone el Departamento de Arquitectura y Diseño, el único autorizado para validar.
- Además, la misma información salía en tres sitios: el sello de la hoja, la lista «Cierre de etapa» y el estado del archivo junto al visor.

## Decisión

1. **El departamento de la disciplina da su dictamen** sobre la versión vigente: favorable, con comentarios, devuelto o rechazado. El favorable queda registrado y el plano sigue en revisión.
2. **Solo Arquitectura y Diseño sella.** Revisión Técnica aprueba (publica) un plano de disciplina solo si el último dictamen de su departamento sobre esa misma versión es favorable. Una versión nueva necesita un dictamen nuevo.
3. **El administrador actúa por quien falta:** sin dictamen favorable, dictamina por la disciplina; con él, sella por Arquitectura.
4. **Legal** sigue aprobando sus documentos legales, que no son planos.
5. **«Cierre de etapa»** se mantiene y dice en qué punto está cada plano de disciplina:
   - «pendiente de revisión de Electricidad»;
   - «dictamen favorable de Electricidad; falta el sello de Arquitectura y Diseño».
6. **Indicadores únicos en la web.** Cada plano muestra lo mismo en la hoja del arquitecto, en la lista del revisor y en la cabecera del visor:
   - el sello (aprobado, pendiente del sello, en revisión, devuelto…);
   - y, si es de disciplina, «Electricidad: pendiente / favorable / devuelto».
     La columna del dictamen deja de repetir el estado del archivo. El departamento ve el botón «Favorable» en lugar de «Aprobar».

## Consecuencias

- **El flujo de planos técnicos tiene un paso más por plano de disciplina:** el dictamen y luego el sello. La etapa sigue cerrándose sola con la última aprobación.
- **Los datos anteriores no se tocan.** Un plano sellado sin dictamen de su disciplina aparece en «Cierre de etapa» como «falta el dictamen de…».
- **El propietario no ve las revisiones:** su visor muestra solo el sello.
- **Pruebas:** se actualizaron las pruebas de la BD (`functions`, `functions.ajustes`, `fase2`, `workflow.smoke`), las de la web y el paso 5 del E2E `prd-flow`.
