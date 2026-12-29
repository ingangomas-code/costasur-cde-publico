# ADR 0008 — Base de conocimiento normativa para los agentes

- **Estado:** aceptada (21/11/2026, al aprobar el autor el plan de reorientación); implementada en R1 (migración 0050)
- **Ámbito:** `fixtures/costasur/datos/`, una nueva migración con el esquema `kb`, `api/src/routes/kb*`, los agentes del CDE (asistente del propietario U1 y revisor del takeoff R2.2)

## Contexto

La normativa real de Costasur (Manual del Contratista 2026, Convenios 2013 y los formularios 01.01 y 01.05) llegó en PDF. El autor pidió que, además de los PDF, esos datos vivan en la base de datos para que los agentes se alimenten de ahí. Hoy la normativa solo existe como texto de PDF y como constantes de un script de análisis del TFM, así que ni el takeoff ni un asistente pueden consultarla ni citarla.

Hay dos tipos de conocimiento:

1. **Reglas estructuradas**, que se calculan: sectores y tipologías, densidad, solares múltiples, infracciones, requisitos por fase, calendario y las decisiones sobre inconsistencias (I1–I9).
2. **Texto normativo**, que se cita: secciones del Manual y de los Convenios.

## Decisión

- **Fuente versionada en el repositorio:** `fixtures/costasur/datos/*.json`, generados por `TFM/analytics/export_normativa_kb.py`. Sin datos personales; los vigila `npm run test:privacy`.
- **Esquema `kb` en la misma base Postgres**, cargado por el seed desde esos JSON:
  - `kb.norm_documents`: código, versión, vigente desde, sustituye a, cuál prevalece y el documento del CDE con el PDF (biblioteca de normativa, R1.5).
  - `kb.norm_fragments`: documento, sección, título, página y texto, con columna `tsvector` en español (`unaccent`) e índice GIN para búsqueda de texto completo.
  - `kb.typologies`, `kb.sector_rules`, `kb.density_rules`, `kb.multi_lot_rules`, `kb.infractions`, `kb.requirements`, `kb.norm_decisions` y `kb.settings` (calendario, reglas de multas y criterio del takeoff, como jsonb por clave).
- **Acceso:** lectura para cualquier usuario autenticado, porque es información institucional sin datos personales. Escritura solo por migración, seed o una función `app.kb_*` auditada de `admin_general`. Cada expediente guarda la versión del Manual con la que se tramitó.
- **Los agentes consultan por la API, nunca por SQL directo:** `GET /api/kb/buscar?q=…` (texto completo, devuelve documento, sección y página para citar), `GET /api/kb/sectores` y `/:id`, `POST /api/kb/evaluar-densidad` (función `app.evaluate_density`), `GET /api/kb/infracciones` y `GET /api/kb/documentos` (con `/:code/archivo` para el PDF). Las mismas funciones se exponen como herramientas del asistente (U1) y del revisor del takeoff (R2.2).
- **Identidad:** un agente actúa siempre con la identidad del usuario (`SET LOCAL app.user_id`), así que solo ve los expedientes que ese usuario ve. La base `kb` no tiene datos personales, así que el agente puede leerla sin restricción.
- **Búsqueda semántica después:** se empieza con texto completo de Postgres. `pgvector` y los embeddings se añaden solo si las pruebas con preguntas reales muestran que el texto completo no basta.

## Consecuencias

- Un cambio de normativa (por ejemplo, Manual VR.5) es una regeneración de los JSON y una migración de datos, y los expedientes antiguos conservan su versión.
- La regla de negocio vive en un solo lugar: el takeoff, la UI y los agentes leen los mismos límites.
- Hay que mantener el exportador del TFM; una prueba de la base comprueba los conteos (33 sectores, 38 infracciones, 4 tipologías…).
- Los montos de las infracciones son de referencia y no se cobran. Esto toca la regla «sin módulos financieros» y queda justificado aquí y en la decisión D2.

## Alternativas descartadas

- **Base vectorial externa (Pinecone, Chroma…):** otro servicio que operar y datos fuera del perímetro de Costasur, para un corpus de un centenar de secciones.
- **La API lee los JSON directamente:** no permite unir reglas con expedientes en SQL ni aplicar las mismas políticas de acceso.
- **Dejarlo en la DuckDB del TFM:** sirve para análisis, no para la aplicación transaccional.
