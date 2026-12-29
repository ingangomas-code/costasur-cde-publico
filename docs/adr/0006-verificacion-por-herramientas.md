# ADR 0006 — Verificación por herramientas open source, no por revisión manual

- **Estado:** aceptada (Ola 0, noviembre de 2026)
- **Ámbito:** `docs/ENGINEERING.md`, `.github/workflows/**`, todas las carpetas de pruebas

## Contexto

El proyecto lo construyen varios agentes de IA en paralelo bajo la dirección del autor. Revisar a mano (o con otros agentes) cada cambio no escala, no es reproducible y no deja evidencia para el tribunal del TFM. Una prueba escrita una vez se ejecuta siempre y gratis.

## Decisión

La autoridad es la CI y `npm run check`, con herramientas open source:

| Capa                      | Herramienta                                                             |
| ------------------------- | ----------------------------------------------------------------------- |
| Estilo y errores comunes  | ESLint + typescript-eslint, Prettier                                    |
| Tipos                     | TypeScript estricto                                                     |
| Permisos, gates e índices | `node:test` contra Postgres real con RLS (`db/tests`)                   |
| API                       | `node:test` + `fastify.inject` (`api/test`)                             |
| Web                       | Vitest + Testing Library; axe-core (accesibilidad); contraste           |
| Rendimiento web           | `web/scripts/check-bundle.mjs` (JS inicial < 150 kB, visores diferidos) |
| E2E                       | Playwright (flujo PRD §16 y matriz de personas)                         |
| Secretos                  | gitleaks                                                                |
| Seguridad estática        | Semgrep OSS                                                             |
| Dependencias              | `npm audit` + Dependabot                                                |

Reglas: nada de mocks de la base de datos; cada regla de seguridad se prueba por rol (el que puede y los que no); un bug corregido lleva primero la prueba que falla; cada informe dice qué **no** se probó.

## Consecuencias

- Una regresión de permisos, de rendimiento (índice que desaparece, chunk pesado en el bundle inicial) o de accesibilidad rompe la CI en vez de depender de que alguien la vea.
- Las pruebas de BD y API necesitan Docker y el seed: son más lentas que las unitarias, pero prueban el sistema real.
- Lo que las herramientas no cubren (contraste con píxeles reales, lectores de pantalla, visores PDF del navegador) se declara explícitamente.

## Alternativas descartadas

- **Revisión por agentes o checklist manual:** no reproducible y sin evidencia.
- **Mocks de BD para acelerar:** probarían el mock, no las políticas RLS.
