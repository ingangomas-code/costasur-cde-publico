# ADR 0004 — Conservar el frontend del MVP (rutas, navegación y pantallas)

- **Estado:** aceptada (Ola 2, noviembre de 2026)
- **Ámbito:** `web/src/app/**`, `web/src/pages/mvp/**`, `web/src/layout/**`

## Contexto

El MVP de Manus ya había sido revisado con Costasur: rutas por rol, Sidebar, TopBar, títulos, botones y estructura de cada pantalla. Su problema era el código (deuda técnica, datos simulados, Supabase), no la experiencia. Rediseñar la navegación a la vez que se reconstruye el backend multiplicaba el riesgo y obligaba a revalidar todo con el cliente.

## Decisión

- Se **conservan** las rutas, la navegación, los textos y la estructura de cada pantalla del MVP (`web/src/app/areas.ts` y `navigation.ts` registran la equivalencia con el MVP).
- Cada pantalla se reescribe por dentro: datos reales con TanStack Query desde hooks por dominio, componentes pequeños de `web/src/ui`, sin mocks ni datos inventados.
- Se aplica la marca oficial (`docs/BRANDING.md`) con tokens semánticos en `web/src/index.css`.
- Rutas con carga diferida; visores pesados (pdf.js, dxf-viewer/three.js) bajo demanda. Presupuesto de JS inicial < 150 kB gzip vigilado por `web/scripts/check-bundle.mjs`.
- La navegación la cambia **el autor**, después y de forma explícita; los agentes no la tocan.

## Consecuencias

- Costasur reconoce la herramienta desde el primer día; el TFM puede comparar MVP y reconstrucción pantalla a pantalla.
- Algunas incoherencias heredadas del MVP (nombres de secciones, jerarquía de encabezados) se corrigen solo cuando afectan a la accesibilidad, sin cambiar el aspecto.

## Alternativas descartadas

- **Rediseño completo:** más «limpio», pero sin validación del cliente y con alto riesgo de alcance.
- **Reutilizar el código del MVP tal cual:** arrastraba la dependencia de Supabase y los datos simulados.
