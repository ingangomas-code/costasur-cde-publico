# ADR 0020 — Estilo de interfaz: variante C con acabado Cristal opcional

- **Estado:** Aceptada (29/11/2026). Decisión del autor.
- **Implementación (fase 0):**
  - tokens en `web/src/index.css`;
  - Inter Tight en `web/index.html`;
  - contraste en `web/src/ui/contrast.test.ts`;
  - guardián en `web/scripts/style-guard.mjs`;
  - capturas en `scripts/persona-screenshots.mjs`.

## Contexto

- El autor consideró repetidamente que la interfaz se veía anticuada («de los 90»). Pidió un aspecto como el de ElevenLabs, Claude o Apple, con los colores Costasur y el verde suavizado.
- **Auditoría de `web/src` (propuesta B, skill design-critique):**
  - los tokens existen, pero el código los esquiva;
  - el punto de partida del guardián son 134 tamaños de texto sueltos, 248 radios grandes, 88 sombras, 65 colores hexadecimales y 65 antetítulos en mayúsculas.
- **Elección del autor:** entre cuatro maquetas, la **variante C** (la línea B pulida) y, como opción, la **variante D**, que es la C con cristal.

## Decisión

1. **Un solo diseño**, el de la variante C:
   - neutros limpios;
   - Inter para leer e Inter Tight para títulos;
   - escala de siete estilos de texto;
   - radios de 7, 12 y 16 px (control, panel y diálogo);
   - elevaciones `e0`, `e1` y `e2`;
   - estados con punto de color y texto;
   - botón principal negro;
   - el verde suavizado (`accent`, #2F7F59) solo para aprobar, sellar, seleccionar y dar foco.
2. **Los colores oficiales** (`brand` #008729 y `brand-blue` #0189D3) quedan para el logo y los elementos de identidad. Montserrat queda solo para la marca del splash.
3. **Acabado Cristal opcional:**
   - es una capa CSS acotada a `[data-finish="glass"]` (`web/src/lib/finish.ts`, `web/src/styles/glass.css`) que se activa con un interruptor y se guarda por persona;
   - sin el atributo no aplica nada;
   - el plano, los diálogos y el texto largo quedan siempre opacos;
   - si el sistema pide reducir la transparencia o no hay `backdrop-filter`, se usa Sólido.
4. **Iconos de formato** en línea:
   - PDF: hoja con líneas;
   - DWG: pluma de dibujo;
   - Imagen: marco;
   - IFC: cubo.
5. **Solo presentación:**
   - no cambian la base de datos, la API, los flujos, los textos, los `aria-*` ni los `data-testid`;
   - los componentes de `web/src/ui` conservan sus props.
6. **Trinquete:** el guardián de estilo forma parte de `npm run check` y de la CI. El número de valores sueltos solo puede bajar.

## Consecuencias

- **Fase 0:**
  - se reasignan los valores de los tokens existentes, así que toda la app cambia de tono sin tocar componentes;
  - los componentes y las pantallas se adaptan en fases posteriores.
- **Verificación de cada fase:**
  - capturas antes y después de las 13 personas, siempre fuera del repositorio;
  - contraste AA en la prueba de tokens;
  - axe.
- **Riesgo de rendimiento:** el cristal desenfoca en tiempo real y en equipos modestos puede costar fotogramas. Por eso es opcional y tiene vuelta automática a Sólido.
- **Fuera de este ADR:** el modo oscuro, y el minimapa y la presencia en vivo del visor, que son funciones nuevas.
