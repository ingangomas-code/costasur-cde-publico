# Políticas de ingeniería — Costasur CDE

Reglas que cumplen **todas** las personas y agentes que tocan este repo. Si algo aquí estorba, se discute y se cambia este documento; no se ignora.

**Principio:** la verificación la hacen **herramientas open source y código** (pruebas, linters, escáneres en CI), no agentes revisando a mano. Un agente escribe la prueba una vez; la CI la ejecuta siempre, gratis.

| Capa                           | Herramienta (open source)                             | Dónde corre             |
| ------------------------------ | ----------------------------------------------------- | ----------------------- |
| Estilo y errores comunes       | ESLint + typescript-eslint, Prettier                  | `npm run check` y CI    |
| Tipos                          | TypeScript estricto                                   | `npm run check` y CI    |
| Permisos y gates de BD         | `node:test` + Postgres real                           | `npm run test:db` y CI  |
| API                            | `node:test` + `fastify.inject`                        | `npm run test:api` y CI |
| Web y E2E                      | Vitest + Testing Library, Playwright                  | Ola 2 en adelante       |
| Secretos                       | gitleaks                                              | CI                      |
| Análisis estático de seguridad | Semgrep OSS (`p/default`, `p/typescript`, `p/nodejs`) | CI                      |
| Dependencias                   | `npm audit` + Dependabot                              | CI y semanal            |

---

## 1. Flujo de Git

- `main` siempre compila y pasa las pruebas. **Nunca se hace push directo** a `main` (excepción: la Ola 0 de arranque).
- Una rama por tarea: `feat/<area>-<descripcion>`, `fix/…`, `chore/…`, `docs/…`, `test/…`.
- **Commits con Conventional Commits:** `feat(api): …`, `fix(db): …`, `test(db): …`, `chore: …`, `docs: …`, `refactor(web): …`. Mensaje en español, imperativo, una sola idea por commit.
- **Pull request obligatorio**, pequeño y enfocado, con CI en verde y la plantilla completa. Merge por _squash_. Quien abre el PR no lo fusiona sin revisión (en trabajo multiagente, integra el coordinador).
- Antes de abrir el PR: `git fetch && git rebase origin/main`.
- Cada agente trabaja en **su propio worktree y rama**; nunca en el checkout principal.
- Prohibido: `--force` sobre `main`, `--no-verify`, commitear `.env`, `storage/`, volcados o secretos.

## 2. Definición de «hecho» (DoD)

Un cambio está hecho cuando:

1. `npm run check` pasa (lint + formato + tipos + pruebas + build).
2. Tiene pruebas nuevas proporcionales (ver §3). Un bug corregido lleva primero su prueba que falla.
3. Si cambia el esquema → migración nueva + pruebas de permisos. Si cambia un endpoint → `docs/api-contract.md` actualizado.
4. Si toca UI → verificado en el navegador (estados cargando / vacío / error, móvil y escritorio) y sin errores en consola.
5. No añade secretos, dependencias innecesarias ni código muerto.
6. La documentación afectada (README, contrato, ADR) está al día.

## 3. Estrategia de pruebas

| Capa                 | Herramienta                                          | Qué se prueba                                                                                | Obligatorio cuando                                 |
| -------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| **BD** (`db/tests`)  | `node:test` + `pg` como rol `cde_app` con RLS activo | Cada función `app.*` y cada política: caso feliz **y** caso prohibido por rol; gates de fase | Cualquier cambio en esquema, políticas o funciones |
| **API** (`api/test`) | `node:test` + `fastify.inject` contra Postgres real  | Por endpoint: 200, 400 (zod), 401, 403, 404, 409                                             | Cualquier endpoint nuevo o modificado              |
| **Web — lógica**     | Vitest + Testing Library                             | Hooks, utilidades, componentes con lógica                                                    | Lógica no trivial                                  |
| **E2E**              | Playwright                                           | Flujo PRD §16 completo (propietario → obra activa) y matriz de personas                      | Antes de cada integración mayor                    |

Reglas:

- **Nada de mocks de la base de datos.** Las pruebas usan Postgres real (Docker) con el seed determinista; las de BD y API corren dentro de una transacción que se revierte.
- La seguridad se prueba **por rol**: no basta con comprobar que el rol correcto puede; hay que comprobar que los demás no.
- Meta de cobertura funcional (no numérica ciega): 100 % de funciones `app.*`, 100 % de políticas RLS y 100 % de endpoints con prueba positiva y negativa.
- Las pruebas son deterministas: sin dependencia de la hora actual ni del orden de ejecución.

## 4. Base de datos y políticas de seguridad

- **Toda tabla nueva** habilita RLS y define políticas explícitas por operación. Sin política = sin acceso.
- `cde_app` **no tiene `DELETE`** en ninguna tabla: se archiva o se revoca, nunca se borra. Eventos y auditoría son append-only (trigger).
- Las **mutaciones de dominio van en funciones `app.*`** (transacción única, validan identidad, rol, fase y gate). La API solo valida forma y delega.
- Funciones `SECURITY DEFINER`: `set search_path` fijo, verificación explícita de `app.current_user_id()`, nunca confiar en parámetros de identidad.
- Errores con SQLSTATE: `42501` no autorizado → 403, `CDE04` no existe → 404, `CDE01` regla incumplida → 409.
- **Migraciones:** numeradas (`0002_…`), _forward-only_, inmutables una vez en `main` (los arreglos van en una migración nueva). Cada migración trae su prueba. Índice en toda clave foránea.
- Sin SQL concatenado: siempre parámetros (`$1…`).

## 5. API

- Un módulo por dominio en `api/src/routes/` (o `modules/`); handlers delgados.
- Entrada validada con **zod**; las salidas son tipos de `shared/`.
- Toda ruta de datos pasa por `requireUser` + `withUser` (RLS con la identidad real). Nunca se usa una conexión sin identidad para leer datos de usuario.
- Errores mapeados de forma centralizada; mensajes en español y sin filtrar detalles internos.
- Listados paginados (`limit` con máximo, orden estable). Sin N+1: una consulta por recurso.
- Logs estructurados (pino), sin datos personales ni contenido de documentos.
- Subidas: límite de tamaño, tipo validado, sha256 calculado, ruta de disco derivada de ids (nunca del nombre que envía el cliente), escritura atómica y limpieza si falla la transacción.

## 6. Frontend

- TypeScript estricto. Datos solo con TanStack Query desde hooks por dominio (`web/src/features/<dominio>/`); **ningún `fetch` suelto en componentes**.
- Componentes pequeños (guía: <200 líneas), un archivo por componente, JSX legible (nada de líneas kilométricas).
- Todo listado y formulario tiene estados **cargando / vacío / error**. Sin `alert()`: modales y avisos propios.
- Accesibilidad básica: etiquetas, foco visible, contraste, navegación por teclado, `aria-*` en controles personalizados.
- Responsive (móvil primero). Estilos solo con tokens de `index.css`; sin colores sueltos.
- Rutas con carga diferida; visores pesados (PDF, DXF, gráficos) bajo demanda. **Presupuesto:** JS inicial < 150 kB gzip.
- **Mapas: MapLibre GL**, siempre con `CasaDeCampoMap` de `web/src/ui/map` (carga diferida, satélite o mapa vectorial de OpenFreeMap, capa de contexto real de Casa de Campo en `web/public/geo/` generada con `node scripts/geo/build-casa-de-campo.mjs` desde OpenStreetMap). Sin datos inventados: lo que no está en OSM no se dibuja.
- **Gráficos: ECharts**, siempre con el componente `EChart` de `web/src/ui` (tema Costasur desde los tokens, carga diferida, `ariaLabel` obligatorio, sin animación con movimiento reducido). Tipos de gráfico nuevos se registran en `web/src/ui/charts/echarts-setup.ts`. Colores de estado con `statusColor()`. Nada financiero. Ejemplos en `/_ui#graficos`.
- Textos de interfaz en español; sin mocks ni datos inventados en pantallas: todo sale de la API.

## 7. Seguridad

- Secretos solo en `.env` (ignorado). `.env.example` documenta variables sin valores reales.
- `CDE_AUTH_MODE=persona` es **solo para local/demo**: la API se niega a arrancar en `NODE_ENV=production` salvo `CDE_ALLOW_PERSONA_IN_PROD=true` explícito. La autenticación real se enchufa en `api/src/auth.ts`.
- `npm audit` en CI (bloquea en severidad alta). Dependencias nuevas: justificar en el PR; preferir librerías mantenidas y pequeñas.
- Cabeceras de seguridad y límites de tasa antes de cualquier exposición fuera de local.
- Nada de datos reales de Costasur en el repo; el seed es ficticio.

## 8. Calidad estática

- **ESLint** (typescript-eslint + react-hooks) y **Prettier** son la autoridad de estilo; no se discute formato.
- `npm run check` = `lint` + `format:check` + `typecheck` + `test` + `build`. Es lo mismo que ejecuta CI.
- Sin `any` salvo justificación en comentario; sin `// @ts-ignore`.

## 9. Documentación y decisiones

- `docs/api-contract.md`: fuente de verdad de endpoints (se actualiza en el mismo PR que los cambia).
- `docs/adr/NNNN-titulo.md`: una decisión de arquitectura por archivo (contexto, decisión, consecuencias).

## 10. Trabajo con varios agentes

- **Propiedad de archivos:** cada agente es dueño de una zona. No edita archivos de otra zona; si lo necesita, lo pide al coordinador o abre un PR mínimo aparte.
- **Contrato congelado:** los agentes no cambian firmas de `app.*` ni de `docs/api-contract.md` sin acuerdo previo; si hace falta, proponen el cambio en un PR separado.
- Conflictos de migraciones: cada agente reserva su rango de números (A: 0010–0019, B: 0020–0029, C: 0030–0039) para evitar colisiones.
- Cada PR describe qué probó y qué no. Nada de «debería funcionar».
- El coordinador integra en orden, ejecuta `npm run check` sobre `main` tras cada merge y resuelve conflictos.
