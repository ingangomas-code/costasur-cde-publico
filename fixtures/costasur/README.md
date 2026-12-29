# Fixtures de Costasur

Documentos y datos de Costasur que el CDE usa en el seed, en las pruebas y en la base de conocimiento normativa. **No contienen datos personales reales.** Los documentos reales llenados (Formulario de Entrega y correo de autorización) quedaron solo en el PC del autor y no entran al repositorio (Fase 0 del plan de reorientación, 21/11/2026).

| Carpeta       | Contenido                                                                                                                                                                                       |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `normativa/`  | Documentos oficiales tal cual: Manual del Contratista 2026 (CSD-PLD-POL-01.02 VR.4, **prevalece**) y Convenios Protectores 2013.                                                                |
| `plantillas/` | Plantillas en blanco: Formulario de Entrega 01.01 v03, Registro de Obra 01.05 VR.5 y carta de autorización del propietario (modelo del CDE). Campos vacíos y metadatos limpios.                 |
| `ejemplos/`   | Ejemplos **ficticios** con pie «DOCUMENTO FICTICIO»: Formulario 01.01 completo e incompleto, Registro 01.05 y correo de autorización. Todos describen el mismo caso: _solar F-27, Los Limones_. |
| `datos/`      | La normativa como datos estructurados (JSON) para la base de conocimiento y los agentes. Ver abajo.                                                                                             |

## El caso ficticio «Los Limones F-27»

Remodelación con ampliación (estudio en segundo nivel y terraza techada) en un solar de 1 850 m² del sector Los Limones (tipología T1: 2 niveles, 10 m, NPT 5 m, retiros 6 / 6 / 5 m).

| Parámetro          | Valor                 | Norma   | Resultado esperado del takeoff |
| ------------------ | --------------------- | ------- | ------------------------------ |
| Huella (ocupación) | 520 m² · 28,1 %       | ≤ 30 %  | Cumple                         |
| Construcción total | 885 m² · 47,8 %       | 15–45 % | **Aviso**: deja someter        |
| Área verde         | 970 m² · 52,4 %       | ≥ 45 %  | Cumple                         |
| Rodamiento         | 360 m² · 19,5 %       | ≤ 25 %  | Cumple                         |
| Altura de cumbrera | 9,20 m                | ≤ 10 m  | Cumple                         |
| Documentos (§5)    | completo / incompleto | todos   | El incompleto **bloquea** (D4) |

El ejemplo incompleto omite: plano de cálculo de áreas, plano de paisajismo, secciones y el set DWG.

Personas y empresas ficticias: correos en dominios `.test` y `.example`, teléfonos `555`, cédulas `000-…`, CODIA `F-…`.

## `datos/`: normativa estructurada

Generados por `TFM/analytics/export_normativa_kb.py` a partir de la transcripción revisada (`normativa_costasur_analysis.py`) y de los PDF de `normativa/`. No editar a mano: corregir la fuente y regenerar.

| Archivo                      | Contenido                                                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `documentos.json`            | Documentos normativos con código, versión, vigencia y cuál prevalece.                                                  |
| `sectores.json`              | Los 33 sectores de la Guía de áreas, su tipología (T1–T4) y si se tratan como punto de villa (supuesto sintético, D5). |
| `densidad.json`              | Límites de ocupación, construcción, área verde y rodamiento, y el ajuste por solares múltiples.                        |
| `infracciones.json`          | Las 38 infracciones del Manual §9 con monto de referencia, gravedad y quién las detecta. El CDE no cobra.              |
| `requisitos.json`            | Requisitos reales por fase y su cobertura actual en el CDE.                                                            |
| `decisiones_normativas.json` | Inconsistencias entre Convenios y Manual, y la regla que aplica el CDE (I1–I9).                                        |
| `calendario.json`            | Comité de Diseño (martes), Directorio (tercer jueves), plazos de mensura y vigencia de licencia.                       |
| `fragmentos.json`            | Manual y Convenios cortados por sección, para que los agentes citen la norma.                                          |

## Guardia de privacidad

`npm run test:privacy` (incluida en `npm run check`):

- Siempre: los ejemplos llevan el pie «DOCUMENTO FICTICIO» en cada página y solo correos de prueba o institucionales, y las plantillas no tienen campos llenos.
- En el PC del autor: si existe `~/.cde-costasur/pii-sha256.txt` (o `CDE_PII_HASHES_FILE`), recorre todos los archivos del repositorio y falla si encuentra un dato personal real. La lista guarda solo huellas sha256, nunca los valores, y no vive en el repositorio.
