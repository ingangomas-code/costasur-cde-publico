/*
 * Cabeceras de seguridad del CDE: una sola política para todo el origen (web + /api).
 * Sin dependencias: `web/vite.config.ts` la importa para servir `vite preview` con la misma CSP.
 *
 * Qué permite y por qué:
 * - Google Fonts: hoja de estilos en fonts.googleapis.com y archivos en fonts.gstatic.com.
 * - Mapa de Casa de Campo (MapLibre GL): estilo, teselas vectoriales y fuentes de OpenFreeMap,
 *   satélite de Esri World Imagery (o MapTiler con clave). MapLibre las pide con fetch
 *   (connect-src) y crea imágenes blob:. Su worker se sirve desde el propio origen.
 * - pdf.js: el worker es un asset local ('self'); `blob:` cubre los workers e imágenes que
 *   pdf.js y three.js puedan crear en memoria. `data:` en fuentes e imágenes por la misma razón.
 * - style-src 'unsafe-inline': pdf.js y dxf-viewer aplican estilos en línea a sus capas.
 */

export type CspDirectives = Record<string, string[]>;

/** Orígenes de los mapas base y de las fuentes de etiquetas del mapa. */
const MAP_ORIGINS = [
  "https://tiles.openfreemap.org",
  "https://server.arcgisonline.com",
  "https://api.maptiler.com",
];

export function contentSecurityPolicy(options: { production: boolean }): CspDirectives {
  const directives: CspDirectives = {
    "default-src": ["'self'"],
    "base-uri": ["'self'"],
    "script-src": ["'self'"],
    "script-src-attr": ["'none'"],
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    "font-src": ["'self'", "data:", "https://fonts.gstatic.com"],
    "img-src": ["'self'", "data:", "blob:", ...MAP_ORIGINS],
    "connect-src": ["'self'", ...MAP_ORIGINS],
    "worker-src": ["'self'", "blob:"],
    "frame-src": ["'self'"],
    "object-src": ["'none'"],
    "frame-ancestors": ["'self'"],
    "form-action": ["'self'"],
  };
  // En http://localhost forzar https rompería los recursos locales: solo en producción.
  if (options.production) directives["upgrade-insecure-requests"] = [];
  return directives;
}

/** Serializa las directivas como valor de la cabecera Content-Security-Policy. */
export function cspHeaderValue(directives: CspDirectives): string {
  return Object.entries(directives)
    .map(([name, values]) => [name, ...values].join(" "))
    .join("; ");
}

/**
 * Referrer: `strict-origin-when-cross-origin` (el valor por defecto de los navegadores) en vez de
 * `no-referrer`, porque la política de uso de las teselas de OSM pide un Referer válido.
 */
export const REFERRER_POLICY = "strict-origin-when-cross-origin";

/** Cabeceras para `vite preview` (la API las pone con @fastify/helmet). */
export function previewSecurityHeaders(): Record<string, string> {
  return {
    "Content-Security-Policy": cspHeaderValue(contentSecurityPolicy({ production: false })),
    "Referrer-Policy": REFERRER_POLICY,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Cross-Origin-Opener-Policy": "same-origin",
  };
}
