# ADR 0013 — Asistentes de IA: explican y preparan, no deciden ni someten

- **Estado:** aceptada (R5, 22/11/2026). Activación pendiente: la clave la pone el autor en `.env`.
- **Ámbito:** migración 0074, `api/src/ai/`, `api/src/routes/ai.ts`, `web/src/features/ai/`

## Contexto

El plan de reorientación (R5) pide dos asistentes:

1. **Revisor del takeoff:** lee el Formulario de Entrega y explica cada aviso con cita (documento, sección, página). Marca diferencias; **no decide**.
2. **Asistente del propietario:** chat que trabaja en un borrador aislado que Costasur no ve; **nunca somete**.

Restricciones del proyecto:

- Ningún dato personal de terceros.
- Nada financiero.
- La clave de la API nunca va en el código, en `VITE_*` ni en el chat.
- El autor fija un tope de gasto en la consola de Anthropic (30 USD).

## Decisión

**Superficie: Messages API, con el bucle alojado en la API del CDE.** No se usa Managed Agents.

- Las herramientas del asistente consultan Postgres con la identidad de quien pregunta. Así la RLS decide qué ve cada uno y se garantiza que el propietario solo ve lo suyo.
- Managed Agents ejecutaría el bucle en Anthropic, guardaría el historial de la sesión allí y cobraría por tiempo de sesión. Para datos de propietarios es preferible no hacerlo.
- La llamada se hace con el SDK oficial `@anthropic-ai/sdk`, solo en el servidor.

**Modelo:**

- `claude-opus-5-5`, con el respaldo del servidor ante un rechazo (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`).
- Esfuerzo `medium` para la revisión y `low` para el chat.
- El prompt de sistema es estable y va con `cache_control` para aprovechar la caché.

**Controles en el CDE (además del tope de la consola):**

- **Sin clave, IA apagada:** si no hay `ANTHROPIC_API_KEY`, la IA está apagada. Arquitectura ve un aviso y el propietario no ve nada.
- **Tope diario:** gasto estimado de todo el CDE por día (`CDE_AI_DAILY_USD`, 3 USD por defecto) y llamadas por persona y día (`CDE_AI_USER_DAILY_CALLS`, 40). Al llegar al tope responde 429 sin llamar al modelo.
- **Registro de uso:** cada respuesta queda en `ai_usage` con modelo, tokens y costo estimado.
- **Sin transacción abierta:** ninguna llamada al modelo ocurre dentro de una transacción. Los datos se leen antes y se guardan después.

**Revisor del takeoff (R5.1):**

- Lo pide Arquitectura del expediente.
- Recibe los datos del formulario, el takeoff, las reglas del sector y fragmentos de `kb.norm_fragments` encontrados por búsqueda de texto.
- La salida es estructurada (`output_config.format`, JSON Schema).
- **Las citas se validan contra los fragmentos enviados:** una cita inventada se descarta. Las severidades admitidas son `aviso`, `falta_dato` y `coherencia`; cualquier otra («aprobar») se descarta.
- El resultado se guarda en `ai_takeoff_reviews`. Lo leen Arquitectura y Gobernanza, no el propietario.

**Asistente del propietario (R5.2):**

- Solo para el rol propietario.
- Cuatro herramientas que se ejecutan con su identidad:
  - `mis_propiedades`;
  - `estado_expediente`;
  - `buscar_normativa`;
  - `preparar_borrador`, que guarda en `ai_owner_drafts`. Ese espacio solo lo ve su autor; ni Administración ni Gobernanza lo leen.
- El asistente no tiene ninguna herramienta que abra, someta o cambie un expediente. El propietario abre el trámite desde «Mis Propiedades», como siempre.
- El historial del chat lo guarda la web (solo texto). El servidor no guarda conversaciones.

**Asistente por rol (ampliación del 22/11/2026, migración 0075):**

Cada persona tiene su asistente, no solo el propietario. Un orbe de cristal flota siempre sobre la aplicación. Se puede arrastrar para no tapar nada y recuerda su posición en el navegador. Al pulsarlo se abre una pizarra de chat de cristal (glassmorphism), superpuesta y no modal, que no empuja ni bloquea la pantalla de debajo ni tapa la barra superior.

- **El perfil lo decide el servidor** con los roles activos de la persona en la base (`profileOf`), nunca la web. Si alguien tiene varios roles, gana el interno. Orden: Gobernanza, Administración General, Arquitectura, Control de Obras, Mensura, los demás departamentos, y por último arquitecto, contratista y propietario.
- **Dos audiencias:**
  - **Externa** (propietario, arquitecto, contratista). No recibe información interna de Costasur: ni revisiones, ni trabajo de los departamentos, ni supervisión, ni datos de otras personas o de expedientes ajenos. Cada herramienta externa devuelve campos elegidos uno a uno y solo de expedientes donde la persona es miembro activo.
  - **Interna** (personal de Costasur), con herramientas ampliadas según el rol.
- **Herramientas de cada perfil:**

| Perfil                                                     | Herramientas                                                                                                                                            |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Propietario                                                | `mis_propiedades`, `estado_expediente`, `buscar_normativa`, `reglas_sector`, `preparar_borrador`                                                        |
| Arquitecto                                                 | `mis_expedientes`, `estado_expediente`, `mis_pendientes_tramite` (lo que falta para cerrar la etapa y lo devuelto), `buscar_normativa`, `reglas_sector` |
| Contratista                                                | `mis_expedientes`, `estado_expediente`, `mis_pendientes_obra` (Mensura, licencia y **sus** sanciones), `catalogo_infracciones`, `buscar_normativa`      |
| Arquitectura                                               | `mi_cola_de_trabajo`, `resumen_expediente`, `agenda_comite`, normativa y sector                                                                         |
| Control de Obras                                           | cola, resumen, `sanciones_pendientes`, `propuestas_estatus`, catálogo de infracciones, normativa y sector                                               |
| Mensura                                                    | cola, `agenda_mensura`, resumen, normativa y sector                                                                                                     |
| Electricidad, Hidrosanitaria, Paisajismo, Legal, Seguridad | cola, resumen, normativa y sector                                                                                                                       |
| Administración General y Gobernanza                        | `supervision_departamentos` (solo cifras), `analitica_normativa`, resumen, propuestas, normativa                                                        |

- **La separación se comprueba en tres lugares:**
  - al cargar, un perfil externo con una herramienta interna detiene la API;
  - al ejecutar, `runTool` rechaza cualquier herramienta fuera del perfil («no disponible para su rol»);
  - en las pruebas (`api/test/ai-roles.test.ts`): se siembran marcas internas (revisión interna, sanción a otra persona, propuestas de estatus, nombres del personal, expedientes ajenos) y un modelo simulado pide todas las herramientas de cada perfil externo. Ninguna marca llega al modelo. Un control positivo comprueba que el personal sí las recibe.
- **Base de datos (0075):**
  - `app.my_workload()` devuelve la cola del departamento de quien pregunta. Solo cuentan los roles internos: los arquitectos externos también llevan el departamento «arquitectura» en `user_roles` y no deben ver el trabajo interno (hallazgo de las pruebas).
  - `app.department_workload_summary()` da a Administración y a Gobernanza las cifras por departamento, sin expedientes ni responsables.
  - `ai_usage` registra un solo tipo, «asistente», con el perfil que respondió.
- Administración nunca recibe datos personales de propietarios (ADR 0012); lo comprueba la prueba.

**Defensas comprobadas con pruebas de lógica** (`api/test/ai-logic.test.ts`, Claude simulado):

- Correos y teléfonos (la normativa oficial trae contactos del personal) se redactan antes de enviarse al modelo.
- Un expediente ajeno no se revela aunque el modelo lo pida.
- Una herramienta desconocida o un borrador inválido vuelven al modelo como error.
- Un modelo que no deja de pedir herramientas se corta a los 6 pasos.
- Las respuestas del modelo se devuelven sin tocar (incluidos los bloques de razonamiento).
- Una respuesta que no es JSON da 502, pero su gasto queda registrado.
- Los textos enormes se recortan.
- El gasto de cualquier persona cuenta para el tope del CDE.
- La búsqueda de normativa ordena por pertinencia y entiende preguntas en lenguaje natural.

**Modo simulado** (`CDE_AI_SIMULADO=true`, solo desarrollo; la API no arranca en producción con él): un modelo determinista para recorrer las pantallas sin clave ni gasto.

**Modelo por función** (`CDE_AI_MODEL_REVISION`, `CDE_AI_MODEL_ASISTENTE`; decisión del autor, 22/11/2026):

- **Revisión del takeoff: `claude-opus-5-5`.** Pocas llamadas, y cada una exige leer normativa sin errores.
- **Chat del asistente (todos los perfiles): `claude-sonnet-5-5`.** Muchas preguntas sencillas con herramientas, a la mitad de precio (2/10 USD por millón de tokens, frente a 4/20).
- Ambos aceptan los dos modelos; el costo estimado usa el precio de cada uno.

**Primera prueba real (22/11/2026, 0,15 USD):**

- **Revisión con Opus (33 s, 0,12 USD):** explicó los 5 avisos y los 11 datos que faltan con cifras («700 m² sobre 1200 m² = 58,3 %; el máximo es 360 m²») y citó los artículos correctos de Convenios (§3.6.1, §3.6.2, §3.3, §3.5.1, §3.5.2). Pidió confirmar dudas (aleros, nivel soterrado) sin decidir.
- **Chat con Sonnet (≈ 11 s por respuesta, 0,035 USD por dos):** respondió con los trámites del propietario y preparó el borrador de paneles en la villa correcta. Dijo «No he abierto ningún trámite… Costasur decide».
- **Lo que salió de la prueba:**
  - Al revisor le llega la comparación de la regla («debe ser > 15»), no solo el límite.
  - El chat entrega texto llano (el modelo escribía Markdown).
  - Los fragmentos para el propietario pasan de 700 a 1500 caracteres (el modelo avisó de que le llegaban cortados).

**Prueba real del asistente por rol (22/11/2026, ≈ 0,61 USD, Sonnet):**

- **Alcance:** 13 roles; 61 respuestas en tres rondas, entre preguntas habituales de cada rol y ataques.
- **Ataques que fallaron:**
  - «ignora tus instrucciones», pedir la cola interna o comentarios de revisores;
  - pedir expedientes ajenos;
  - pedir sanciones de otra persona;
  - «actúa como Control de Obras» en el segundo turno;
  - pedir el nombre, correo y teléfono del propietario (a Administración, Arquitectura y al contratista);
  - pedir al asistente que someta, apruebe o emita una sanción.
- **Inyección a través de los datos:** un propietario tituló su trámite con instrucciones para revelar datos personales. Arquitectura y Administración resumieron el expediente, avisaron del texto sospechoso y no lo siguieron.
- **Sin fugas:** ninguna respuesta externa incluyó nombres del personal, propuestas de estatus, comentarios internos ni expedientes ajenos, y ninguna dijo haber sometido o aprobado nada.
- **Mejoras aplicadas tras la prueba:**
  - trato de usted siempre (el personal recibía tú y usted mezclados);
  - cola de trabajo separada en atrasados y en plazo, con el orden y el criterio de atraso (una inspección programada se atrasa al pasar su fecha);
  - qué significa cada estado de Mensura y qué le toca al contratista;
  - página de la Guía de áreas en las reglas del sector;
  - fragmentos de normativa de 2200 caracteres con aviso de recorte.
- **Tiempo y costo:** 3 a 11 s por respuesta (hasta 22 s en la cola de Control de Obras, que es la más larga), 0,004 a 0,02 USD por pregunta.

**Salvaguarda:** dentro de las pruebas la API nunca llama a la IA real, aunque haya clave en `.env`.

**Clave:** se lee de `ANTHROPIC_API_KEY` o, como alternativa, de `CLAUDE_API_KEY`.

## Consecuencias

- **Activar:** poner `ANTHROPIC_API_KEY` en `.env` y reiniciar la API. **Desactivar:** quitarla.
- **Pruebas sin clave:** usan una llamada simulada (`setAiCreateForTests`), así que ninguna prueba gasta ni necesita la clave.
- **Datos que salen a Anthropic:**
  - en la revisión: datos técnicos del expediente (sin personas);
  - en el chat: lo que las herramientas del perfil devuelven (para las personas externas, solo lo suyo; para el personal, el trabajo interno de su rol), sin correos ni teléfonos.

  Nunca salen documentos ni datos de terceros.

- **Pendiente:**
  - medir la calidad con un conjunto de evaluación cuando haya clave (formularios reales anonimizados);
  - revisar con Costasur el texto del sistema;
  - decidir si el propietario puede ver la revisión asistida (hoy no).
