# ADR 0014 — Visor de planos DWG/DXF y de modelos IFC

- **Estado:** Aceptada (23/11/2026)
- **Contexto de la decisión:** el autor, tras ver que el visor DXF del MVP no servía para planos reales y que el DWG no se podía ver.

## Contexto

- Casi todos los planos que reciba Costasur salen de AutoCAD, en DWG. El CDE los guardaba, pero el DWG no se veía en el navegador y el visor DXF solo dibujaba líneas sobre fondo negro, sin textos, capas ni medición.
- El DWG es un formato cerrado pero no exclusivo de Autodesk: lo leen otros programas y librerías libres. No hace falta ninguna API de Autodesk, que además subiría los planos a su nube.
- Prueba con dos planos reales del autor (solo en local, nunca en el repositorio):
  - convertidos de DWG (AutoCAD 2018–2026, AC1032) a DXF con **LibreDWG** en 0,4–1,9 s, con todas sus entidades, sin xrefs ni objetos ilegibles;
  - las cotas confirman la escala real en metros;
  - un plano declaraba «pulgadas» en la cabecera y estaba dibujado en metros: no basta con la cabecera;
  - otro tenía tres láminas repartidas por el espacio modelo (1 769 m de ancho): hay que encuadrar por lámina.
- El IFC real del Lote E (134,8 MB, IFC2X3, 8 niveles, 1 321 elementos) se convierte con **IfcOpenShell** en 72–117 s a un GLB de 19,4 MB y 0,5 MB de datos.
- El visor 3D del Lote E (Antigravity) sigue esa misma idea (IFC → GLB con IfcOpenShell y three.js), pero con scripts globales y fuera del estilo del CDE. Se toma la idea, no el código (regla del TFM: no mezclar el Lote E en el CDE).

## Decisión

1. **El original nunca se toca.** Es el documento oficial, con sus versiones, y es lo que se descarga. Para verlo, el servidor genera **derivados** (`document_renditions`):

   | Original | Derivado                                                                               | Herramienta (libre, proceso aparte)             |
   | -------- | -------------------------------------------------------------------------------------- | ----------------------------------------------- |
   | DWG      | `dxf`                                                                                  | `dwg2dxf` de LibreDWG (GPL)                     |
   | IFC      | `glb` (malla 3D, metros, nodos con el GUID) y `bim` (niveles y datos de cada elemento) | IfcOpenShell (LGPL), `api/tools/ifc_convert.py` |
   - **Conversión:** empieza al subir la versión, fuera de la transacción y de una en una. Si el servidor se reinicia a mitad, abrir el documento la vuelve a pedir.
   - **Estado de cada derivado:** `pendiente`, `listo`, `fallido` o `no_disponible` (cuando el servidor no tiene la herramienta). En los dos últimos casos el visor lo explica y ofrece el original.
   - **Acceso:** lee el derivado quien puede leer la versión (RLS). Nadie más.

2. **Visores con el estilo del CDE.** La misma barra y el mismo panel lateral que el visor PDF (`ViewerParts`), y las mismas fichas de documento.
   - **Planos (DWG/DXF), con dxf-viewer:**
     - fondo claro u oscuro y textos visibles (tipografía servida por el CDE);
     - capas que se encienden y apagan;
     - láminas detectadas automáticamente; abre la principal;
     - unidades comprobadas con las cotas del plano (la cabecera puede mentir), con selector manual;
     - medición de distancia y área con enganche a vértices, en metros del dibujo.
   - **Modelos (IFC), con three.js:**
     - vista 3D y en planta;
     - niveles que se ocultan;
     - corte horizontal a 1,20 m sobre el piso de un nivel;
     - datos del elemento seleccionado (nivel, clase IFC y propiedades);
     - medición de distancias en metros.
   - **Sin nada financiero:** costos, 4D y 5D siguen siendo del Lote E.

3. **Categoría «Modelo BIM (IFC)»** (`modelo_bim`), opcional en anteproyecto y en planos técnicos. La sube quien tramita y no es requisito mínimo de ninguna etapa.

4. **Tope de subida: 200 MB.** Cubre modelos IFC reales; antes era de 50 MB.

5. **Pruebas:** usan conversores falsos y nunca ejecutan LibreDWG ni IfcOpenShell, igual que con la IA (ADR 0013).

## Consecuencias

- **Instalación** (ver `LOCAL_SETUP.md`):
  - `CDE_DWG2DXF`: el ejecutable de LibreDWG. En Windows va en `.tools/`, que git ignora.
  - `CDE_PYTHON`: un Python con IfcOpenShell instalado.
  - En el perfil de producción (Ola 4), los dos se instalan en la imagen Docker.
- **Sin herramientas** el CDE funciona igual: guarda y descarga el archivo, y el visor dice que el servidor aún no puede convertirlo.
- **Limitaciones conocidas:**
  - objetos propios de AutoCAD Architecture o Civil 3D, si los hay, solo se ven por su dibujo de reemplazo;
  - un DWG con xrefs sin insertar llega sin esa base;
  - un IFC muy grande tarda minutos en convertirse la primera vez.
- **Base del takeoff de planos:** la lectura del DWG con unidades fiables y la medición son la base de ese takeoff (ADR 0015), que queda como mejora futura.
