# ADR 0005 — Monorepo con workspaces de npm

- **Estado:** aceptada (Ola 0, noviembre de 2026)
- **Ámbito:** raíz del repo, `package.json`

## Contexto

Web, API y base de datos cambian juntas: un endpoint nuevo suele llevar migración, tipos, pantalla y pruebas. Además el trabajo se reparte entre varios agentes en paralelo, cada uno en su worktree, con su base de datos y sus puertos.

## Decisión

- Un solo repositorio con **workspaces de npm**: `web/` (React 19 + Vite), `api/` (Fastify + `pg`), `shared/` (tipos y constantes del contrato) y `db/` (migraciones, seeds y pruebas con `node:test`).
- Un solo `npm run check` (lint + formato + tipos + pruebas de BD, API y web + build con presupuesto de bundle) que es exactamente lo que ejecuta la CI.
- Aislamiento por agente: `npm run agent:env -- <slot>` genera un `.env` con base `costasur_cde_<slot>` y puertos propios (API 40x0, web 30x0) sobre el mismo contenedor de Postgres.
- Propiedad de archivos por zonas: un escritor por conjunto de archivos; rangos de migraciones reservados por agente.

## Consecuencias

- Un cambio de contrato se ve entero en un solo PR (SQL, API, tipos, UI y pruebas).
- `shared/` evita que web y API diverjan en nombres de fases, estados o categorías.
- Se depende de que todos usen la misma versión de Node (≥ 20) y de un `package-lock.json` único.

## Alternativas descartadas

- **Repos separados por capa:** versiones cruzadas y PRs coordinados para cada cambio.
- **Turborepo/Nx:** útiles a mayor escala; hoy añadirían configuración sin ganancia clara.
