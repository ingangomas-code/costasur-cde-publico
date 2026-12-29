# Guía visual del Costasur CDE

Material explicativo del sistema: cómo funciona, quién hace qué y qué pasa en cada fase. Estilo sobrio y moderno, con Inter (la tipografía de la app) y el verde de Costasur como único acento.

## Qué hay

| Archivo                                                              | Qué es                                                                                    |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `exportes/Costasur-CDE-guia.pdf`                                     | La guía completa en A4 (18 páginas): principios, perfiles, fase por fase, visor, glosario |
| `exportes/Costasur-CDE-infografias.pdf`                              | Las ocho infografías en un PDF apaisado (1600 × 1000), una por página                     |
| `exportes/infografia-N-*.png`                                        | Cada infografía en PNG (3200 × 2000) para presentaciones                                  |
| `exportes/workflow-nodos.png`                                        | El workflow del trámite dibujado como nodos, al estilo de un editor de automatización     |
| `bpmn-tramite.html`, `bpmn/tramite-costasur.bpmn`                    | El trámite en BPMN 2.0, un carril por perfil (se abre en Camunda Modeler o bpmn.io)       |
| `exportes/bpmn-tramite.svg`                                          | El BPMN en SVG vectorial, para el documento del TFM                                       |
| `guia.html`, `infografias.html`, `workflow-nodos.html`, `estilo.css` | Las fuentes, editables                                                                    |
| `img/`                                                               | Cuatro ilustraciones generadas con Gemini (portada, revisión, obra, villa terminada)      |

Las infografías:

1. El CDE en una imagen (sistema).
2. El recorrido de un trámite (tres vías y controles).
3. Quién es quién: los 13 perfiles (agrupación funcional, no el organigrama oficial).
4. Qué hace cada quien en cada fase (matriz).
5. Un plano, de la carga al sello (ADR 0016).
6. Del anteproyecto a la Carta de aprobación.
7. La obra: de la licencia al cierre.
8. Tres capas, una sola verdad (arquitectura técnica).

## Regenerar

Desde `COSTASUR-CDE/` (necesita conexión para las fuentes de Google):

```bash
node docs/guia/build.mjs              # todo: infografías, guía y nodos
node docs/guia/build.mjs infografias  # o solo una parte: infografias | guia | nodos | bpmn
```

El BPMN se edita en `bpmn/generar-bpmn.mjs` (tabla de nodos, flujos y notas, con la disposición calculada por columnas y carriles): `node docs/guia/bpmn/generar-bpmn.mjs` escribe el `.bpmn` y lo incrusta en `bpmn-tramite.html`, que así abre también sin servidor. Si cambia una regla del flujo en la base, cámbiala ahí.

La guía usa los PNG de `exportes/`: si cambias una infografía o los nodos, exporta esa parte antes que la guía.

## Reglas

- Todos los nombres, expedientes y cifras de ejemplo son ficticios (p. ej. «Los Limones F-27»).
- Las ilustraciones son generadas con IA y no representan obras reales de Casa de Campo.
- Si cambia una regla del dominio (fases, quién sella, plazos), actualiza la infografía y la ficha de fase correspondientes.
