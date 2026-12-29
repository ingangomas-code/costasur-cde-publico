# Instalación local desde cero (Windows + Docker Desktop, < 15 min)

Deja el CDE funcionando en `http://localhost:3000` con la base demo. Probado en Windows 11 con Docker Desktop (backend WSL 2), Node 24 y PowerShell. En macOS y Linux los pasos son los mismos cambiando los comandos de copia.

## 1. Requisitos (≈ 5 min si falta alguno)

| Herramienta    | Versión              | Comprobación     |
| -------------- | -------------------- | ---------------- |
| Docker Desktop | 4.x, motor en marcha | `docker version` |
| Node.js        | 20 o superior (LTS)  | `node --version` |
| npm            | el que trae Node     | `npm --version`  |
| Git            | cualquiera reciente  | `git --version`  |

- Docker Desktop: instálalo, ábrelo y espera a que el icono diga _Engine running_. En Windows usa el backend WSL 2.
- Node: instalador LTS de nodejs.org (o `winget install OpenJS.NodeJS.LTS`).
- Con Internet: la web carga Google Fonts y las teselas del mapa de OpenStreetMap.

## 2. Código y configuración (1 min)

```powershell
git clone https://github.com/ingangomas-code/costasur-cde-publico.git
cd costasur-cde-publico
Copy-Item .env.example .env
```

El `.env` por defecto sirve tal cual: Postgres en el puerto **55432**, API en **4000** y web en **3000**. No se versiona.

## 3. Dependencias (≈ 2–3 min)

```powershell
npm install
```

## 4. Base de datos (≈ 1 min)

```powershell
npm run db:up      # Postgres 17 en Docker: contenedor costasur-cde-db, volumen propio
npm run db:reset   # esquema (migraciones), seed demo y 14 PDF demo en storage/
```

`db:up` devuelve el control enseguida; si `db:reset` falla con _connection refused_, espera unos segundos a que el contenedor esté _healthy_ (`docker ps`) y repítelo.

## 5. Arrancar (≈ 30 s)

Dos terminales:

```powershell
npm run dev:api    # API en http://localhost:4000 (GET /api/health → {"status":"ok"})
```

```powershell
npm run dev:web    # Web en http://localhost:3000 (proxy /api → :4000)
```

Abre `http://localhost:3000`, elige un perfil y pulsa «Iniciar Sesión». Cada perfil tiene los permisos reales de su rol. Para la demo guiada, sigue [`GUIA_PASEO_COMPLETO.md`](GUIA_PASEO_COMPLETO.md).

## 6. Verificar (opcional, ≈ 3–4 min)

```powershell
npm run check      # lint + formato + tipos + pruebas BD/API/web + build (lo mismo que la CI)
```

Pruebas de extremo a extremo con Playwright (la primera vez descarga Chromium):

```powershell
npx playwright install chromium
npm run test:e2e   # reinicia la base del .env y recorre el flujo PRD §16 en el navegador
```

- **Límite de cargas:** el flujo PRD sube unas cuarenta láminas seguidas con la misma persona. Por eso, la API que arranca Playwright sube el límite de cargas por minuto (`CDE_RATE_LIMIT_UPLOAD_MAX=300`).
- **Servidor ya abierto:** si ya tienes `npm run dev:api` abierto en el mismo puerto, Playwright lo reutiliza con su límite normal (30) y el flujo puede fallar con 429. Ciérralo antes o pon el límite en tu `.env`.
- **Base de trabajo:** `npm run test:e2e` reinicia la base del `.env` y vacía `storage/`. Para no tocar tu base de trabajo, apunta `DATABASE_URL_OWNER`, `DATABASE_URL_APP`, `API_PORT`, `WEB_PORT`, `VITE_API_URL` y `CDE_STORAGE_DIR` a una base y una carpeta temporales (variables de entorno, que mandan sobre el `.env`).

Medición de rendimiento de los listados con volumen sintético (≈ 3 min; no modifica la base):

```powershell
npm run db:perf
```

## Variables de entorno útiles

| Variable                     | Por defecto | Para qué                                                            |
| ---------------------------- | ----------- | ------------------------------------------------------------------- |
| `POSTGRES_PORT`              | `55432`     | Puerto del contenedor de Postgres en el host                        |
| `API_PORT` / `WEB_PORT`      | 4000 / 3000 | Puertos de la API y de la web                                       |
| `CDE_AUTH_MODE`              | `persona`   | Selector sin contraseña. **Solo local** (ADR 0002)                  |
| `CDE_STORAGE_DIR`            | `./storage` | Carpeta de documentos (no se versiona)                              |
| `CDE_MAX_UPLOAD_MB`          | `50`        | Tamaño máximo de archivo                                            |
| `CDE_JSON_BODY_LIMIT_KB`     | `256`       | Tamaño máximo de un cuerpo JSON                                     |
| `CDE_RATE_LIMIT_ENABLED`     | `true`      | Límites de tasa por IP (ADR 0007)                                   |
| `CDE_RATE_LIMIT_MAX`         | `1200`      | Peticiones por minuto (general)                                     |
| `CDE_RATE_LIMIT_PERSONA_MAX` | `120`       | Cambios de persona por minuto                                       |
| `CDE_RATE_LIMIT_UPLOAD_MAX`  | `30`        | Subidas por minuto                                                  |
| `CDE_TRUST_PROXY`            | `false`     | `true` detrás de un proxy inverso (IP real desde `X-Forwarded-For`) |
| `LOG_LEVEL`                  | `info`      | Nivel de los logs JSON de la API                                    |

Para varios entornos en paralelo (agentes o pruebas), `npm run agent:env -- b` genera un `.env` con base `costasur_cde_b` y puertos 4020/3020 en el mismo contenedor.

## Visor de planos DWG y modelos IFC (opcional, ADR 0014)

Sin estas herramientas el CDE guarda y descarga DWG e IFC, pero no los muestra en el navegador.

- **DWG → DXF (LibreDWG):** descarga el zip de Windows de [las versiones de LibreDWG](https://github.com/LibreDWG/libredwg/releases) y descomprímelo en `.tools/libredwg/` (git lo ignora). En `.env`: `CDE_DWG2DXF=.tools/libredwg/dwg2dxf.exe`. En Linux: `dwg2dxf` del paquete de LibreDWG.
- **IFC (IfcOpenShell):** `pip install ifcopenshell` en el Python que indique `CDE_PYTHON` (por defecto `python`). Comprueba con `python -c "import ifcopenshell; print(ifcopenshell.version)"`.
- Reinicia la API. Al subir un DWG o un IFC, el visor muestra «Convirtiendo…» y después el plano o el modelo. Un IFC de 135 MB tarda 1–2 minutos la primera vez.
- Los planos reales (con datos personales) se prueban solo en local: nunca al repositorio.

## Activar los asistentes de IA (opcional, R5)

Sin clave, el CDE funciona igual: la tarjeta de revisión asistida de Arquitectura avisa de que la IA está apagada y el chat del propietario no aparece. Para activarla:

1. Cree una clave en la consola de Anthropic y **ponga un tope de gasto** allí.
2. Escríbala en `.env` (nunca en el código, en `VITE_*` ni en un chat): `ANTHROPIC_API_KEY=...` (también vale `CLAUDE_API_KEY`).
3. Opcional: el modelo de cada función (`CDE_AI_MODEL_REVISION`, Opus 5.5 por defecto; `CDE_AI_MODEL_ASISTENTE`, Sonnet 5.5 por defecto) y `CDE_AI_DAILY_USD` (tope diario del CDE, 3 USD por defecto) y `CDE_AI_USER_DAILY_CALLS` (40 llamadas por persona y día).
4. Reinicie la API (`npm run dev:api`). `GET /api/ia/estado` debe responder `enabled: true`.

**Sin clave, para probar las pantallas:** `CDE_AI_SIMULADO=true` en `.env` (o al arrancar: `CDE_AI_SIMULADO=true npm run dev:api`) activa un modelo simulado y determinista. Recorre el camino real (datos, herramientas con la identidad del usuario, citas validadas, borradores, registro de uso) sin IA real ni gasto, y cada respuesta lo dice. Está prohibido en producción y la API no arranca si se intenta.

Cada llamada queda registrada en `ai_usage` con sus tokens y su costo estimado. Las pruebas usan una llamada simulada y nunca gastan. Decisiones: [ADR 0013](adr/0013-asistentes-ia.md).

## Comprobar la CSP en el navegador

`npm run dev:web` no envía la CSP (React Refresh usa un script en línea). Para ver la web con la política real:

```powershell
npm run build
npx vite preview --config web/vite.config.ts web   # http://localhost:3000 con la misma CSP que la API
```

## Problemas frecuentes

| Síntoma                                                     | Solución                                                                                                                    |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `npm run db:up` → _error during connect_ / _pipe not found_ | Docker Desktop no está arrancado. Ábrelo y espera a _Engine running_.                                                       |
| _port is already allocated_ (55432)                         | Otro Postgres usa el puerto: cambia `POSTGRES_PORT` y el puerto de `DATABASE_URL_*` en `.env`, y repite `db:up`.            |
| `Port 3000 is already in use` / `4000`                      | Cierra el proceso que lo usa o cambia `WEB_PORT`/`API_PORT` (y `VITE_API_URL`) en `.env`.                                   |
| La web muestra «Error interno» o no hay personas            | La API no está arrancada o la base no tiene seed: `npm run db:reset` y reinicia `dev:api`.                                  |
| Respuestas 429 «Demasiadas solicitudes»                     | Límite de tasa alcanzado (pruebas masivas): espera un minuto o fija `CDE_RATE_LIMIT_ENABLED=false` en `.env` solo en local. |
| Documentos que no abren tras borrar `storage/`              | `npm run db:reset` regenera los PDF demo y comprueba su sha256.                                                             |
| Avisos de fin de línea (CRLF) en Git                        | El repo fuerza LF (`.gitattributes`); `npm run format` deja todo en orden.                                                  |

## Empezar de cero

```powershell
npm run db:reset   # borra esquemas, reaplica migraciones, seed y storage/
npm run db:down    # para el contenedor (el volumen con los datos se conserva)
docker volume rm costasur-cde_cde_pgdata   # borra también los datos (irreversible)
```
