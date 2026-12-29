# ADR 0023 — Acabado pulido: hoja de trabajo, visor primero e indicadores por prioridad

- **Estado:** Propuesta (28/12/2026). El autor aprobó el diseño sobre el prototipo «CDE Costasur pulido»; pasa a Aceptada cuando apruebe la rama.
- **Sustituye, en lo que se indica:** los valores de color, radios, tamaños y botón principal del [ADR 0020](0020-estilo-variante-c-cristal.md) y la letra de los títulos de pantalla del [ADR 0022](0022-tipografia-geist.md). Lo demás de los dos sigue vigente, incluido el acabado Cristal.
- **Implementación:** `web/src/index.css`, `web/src/ui`, `web/src/layout`, `web/src/features/workspace`, `web/src/features/indicators`, `web/src/pages/login` y `web/src/styles/glass.css`.

## Contexto

- El autor quiere en el CDE el mismo cuidado visual que en sus otros productos: limpio, moderno y con lados redondos, **sin que deje de ser el CDE de Costa Sur**.
- En el visor, el plano quedaba por debajo de cabeceras, pestañas y barras: en una pantalla de portátil se veía menos de la mitad de la lámina.
- En los paneles, ocho medidores iguales competían entre sí y no se leía qué atender primero.

## Decisión

1. **No cambia el producto.** Rutas, permisos, flujos, reglas, datos y textos son los mismos. No se tocan `api/`, `db/` ni `shared/`.
2. **Hoja de trabajo.** El menú va sobre un fondo verdoso muy claro y el contenido en una hoja blanca con esquinas redondas, que se desplaza por dentro en escritorio. El cambio de perfil y «Cerrar Sesión» van al pie del menú; en el teléfono, donde el menú está cerrado, el selector de perfil está a la vista en la barra superior.
3. **El plano manda.** El título del expediente sube a la barra superior; las pestañas y la ruta de fases comparten una línea («Fase 5 de 9», que abre el recorrido completo); la barra del visor queda en una sola línea; las herramientas flotan debajo de la lámina, y el PDF abre con la hoja entera a la vista.
4. **Indicadores por prioridad.** Un indicador guía al frente, con su arco y su meta, y los demás en filas: primero los que están fuera de meta, de más lejos a más cerca. El rojo se queda en el guía y en el punto del grupo. La vista «Lista» conserva el orden y los códigos del Excel.
5. **Mapa y Comité juntos.** En el mapa de Administración General, el mapa ocupa el alto de la ventana y al lado van las sesiones del Comité y el Directorio y las propiedades. La ficha de la propiedad se abre sobre el mapa.
6. **Listas en filas.** Los expedientes dejan de ser tarjetas de media pantalla: caben muchos más por ventana.
7. **Entrada en dos columnas:** la marca y el mar a un lado; los perfiles, a la vista, al otro. El `<select>` de siempre sigue ahí para el teclado y las pruebas.
8. **Color y forma.**
   - El verde Costasur (`accent`, #007A2B) es la acción principal; antes era negro.
   - Neutros con un punto de verde; el azul queda para «en revisión» y los gráficos.
   - Controles con los lados redondos; paneles de 18 px y diálogos de 24 px.
   - Texto de lectura de 15 px y nada por debajo de 13 px.
9. **Montserrat para el título de cada pantalla y las cifras grandes** (`font-title`). Es la letra del logotipo. Todo lo demás sigue en Geist.
10. **Solo modo claro.** El modo oscuro se propuso en el prototipo; no entra aquí.

## Consecuencias

- El guardián de estilo no sube: baja en tamaños sueltos, radios y sombras.
- `web/src/ui` solo gana props opcionales (`aside` y `barClassName` en `Tabs`); ninguna cambia de significado.
- La barra superior ofrece un hueco (`useTopBarSlot`) para el título del expediente abierto; en el teléfono el título va en la página.
- El menú, la barra y la hoja ocupan el alto exacto de la ventana en escritorio: quien se desplaza es `<main>`, no el documento.
- Las capturas de `docs/guia` muestran el acabado anterior hasta que se regeneren.
