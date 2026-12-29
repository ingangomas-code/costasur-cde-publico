# ADR 0022 — Tipografía Geist en toda la interfaz

- **Estado:** Aceptada (15/12/2026). Decisión del autor tras comparar cuatro opciones sobre la pantalla real del visor.
- **Muestra comparada:** Inter + Inter Tight (la anterior), Geist, Inter Display y Manrope. Era la misma pantalla de Arquitectura en el expediente del Lote 6, con los mismos tamaños y colores; solo cambiaba la letra.
- **Implementación:**
  - `web/index.html`: enlace de Google Fonts con Geist en lugar de Inter e Inter Tight.
  - `web/src/index.css`: `--font-sans` y `--font-display`.
  - `web/src/ui/charts/theme.ts`: texto de los gráficos.

## Contexto

- El autor veía la letra del CDE «anticuada» y genérica. Inter es la letra por defecto de muchísimos sistemas.
- El estilo aprobado (variante C, ADR 0020) no cambia: tokens de tamaño, peso, interlineado y espaciado, colores, radios y sombras.

## Decisión

- Geist para leer y para títulos.
- Montserrat sigue solo en la marca del splash.
- Geist es la misma letra de la lámina del flujo del trámite y del video de presentación, así que la app y el material de presentación quedan iguales.
- El proveedor (Google Fonts) es el mismo, así que la CSP de `api/src/lib/security-headers.ts` no cambia.

## Consecuencias

- Cambia solo la familia de letra; la escala de texto cerrada (`text-display` … `text-caption`) sigue igual.
- Geist es algo más ancha que Inter. Los textos que ya se cortaban con puntos suspensivos siguen haciéndolo igual.
