# ADR 0007 — Cabeceras de seguridad, CSP única y límites de tasa en la API

- **Estado:** aceptada (Ola 3, noviembre de 2026)
- **Ámbito:** `api/src/server.ts`, `api/src/lib/{security-headers,rate-limit,logging,shutdown}.ts`, `web/vite.config.ts`

## Contexto

`docs/ENGINEERING.md` §7 exige cabeceras de seguridad y límites de tasa antes de cualquier exposición fuera de local. La web y la API comparten origen (en desarrollo, el proxy de Vite; en producción, un proxy inverso), y la web carga recursos de terceros: Google Fonts y teselas de OpenStreetMap. pdf.js usa un worker propio.

## Decisión

- **Una sola política CSP para todo el origen**, definida en `api/src/lib/security-headers.ts` (sin dependencias). La aplica `@fastify/helmet` en la API y `vite preview` la reutiliza para servir el build con la misma cabecera:
  `default-src 'self'`; `script-src 'self'` (sin `unsafe-inline` ni `unsafe-eval`); `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`; `font-src 'self' data: https://fonts.gstatic.com`; `img-src 'self' data: blob: https://tile.openstreetmap.org`; `worker-src 'self' blob:`; `connect-src 'self'`; `object-src 'none'`; `frame-ancestors 'self'`; `form-action 'self'`; `upgrade-insecure-requests` solo en producción.
- `Referrer-Policy: strict-origin-when-cross-origin` (no `no-referrer`): la política de uso de las teselas de OSM pide un Referer válido. HSTS solo en producción. `crossOriginEmbedderPolicy` desactivado (las teselas son imágenes de otro origen).
- **Límites de tasa** (`@fastify/rate-limit`) por IP y minuto, con contadores separados por cubeta para que subir archivos no gaste el cupo de navegar: general 1200, `POST /api/auth/persona` 120, subidas multipart 30; `/api/health` exenta. Configurables por entorno (`CDE_RATE_LIMIT_*`) y desactivables para E2E masivos.
- Cuerpo JSON máximo 256 kB (`CDE_JSON_BODY_LIMIT_KB`) → 413 en español.
- `x-request-id` en todas las respuestas (se acepta el de un proxy si es seguro).
- Logs JSON (pino) sin cabeceras, cookies, identidad ni querystring; `redact` como defensa en profundidad.
- Cierre ordenado en `SIGINT`/`SIGTERM`: Fastify deja de aceptar (503), termina lo pendiente y se cierra el pool.

## Consecuencias

- `vite dev` no lleva CSP: React Refresh inyecta un script en línea. La CSP se comprueba con `vite build && vite preview` (o en el despliegue real).
- `style-src 'unsafe-inline'` se mantiene porque pdf.js y dxf-viewer aplican estilos en línea a sus capas; el riesgo es bajo con `script-src 'self'`.
- Detrás de un proxy inverso hay que fijar `CDE_TRUST_PROXY=true` para que el límite sea por IP real y no por la del proxy.
- El almacén de contadores es en memoria: con varias instancias de la API haría falta Redis (Ola 4).

## Alternativas descartadas

- **CSP distinta para la API (`default-src 'none'`):** más estricta para JSON, pero la web y la API comparten origen y los PDF se sirven por `/api`; dos políticas divergirían.
- **Sin límite propio para el selector de persona:** es el punto más fácil de abusar del modo persona.
