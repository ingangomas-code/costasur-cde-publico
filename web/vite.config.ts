import { createReadStream, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { loadEnv, type Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { previewSecurityHeaders } from "../api/src/lib/security-headers.ts";

/**
 * Fuentes estándar de pdf.js (Helvetica, Times…): los PDF que genera el CDE (sello, cartas) no
 * las incrustan y pdf.js las pide a `standardFontDataUrl`. Se sirven desde el propio CDE en
 * /pdfjs/standard_fonts/ (en desarrollo desde node_modules; en el build, copiadas), nunca
 * desde un CDN: la CSP no cambia.
 */
function pdfjsStandardFonts(): Plugin {
  const dir = fileURLToPath(new URL("../node_modules/pdfjs-dist/standard_fonts", import.meta.url));
  const prefix = "/pdfjs/standard_fonts/";
  return {
    name: "cde-pdfjs-standard-fonts",
    configureServer(server) {
      server.middlewares.use(prefix, (req, res, next) => {
        const name = decodeURIComponent((req.url ?? "").split("?")[0]!.replace(/^\//, ""));
        if (!/^[\w.-]+$/.test(name)) return next();
        res.setHeader("Content-Type", "application/octet-stream");
        createReadStream(join(dir, name))
          .on("error", () => next())
          .pipe(res);
      });
    },
    generateBundle() {
      for (const name of readdirSync(dir)) {
        this.emitFile({
          type: "asset",
          fileName: `pdfjs/standard_fonts/${name}`,
          source: readFileSync(join(dir, name)),
        });
      }
    },
  };
}

// Los puertos salen del .env de la raiz: cada worktree/agente usa los suyos (npm run agent:env).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL("..", import.meta.url)), "");
  const webPort = Number(env.WEB_PORT ?? 3000);
  const apiPort = Number(env.API_PORT ?? 4000);
  return {
    plugins: [react(), tailwindcss(), pdfjsStandardFonts()],
    // Chunks diferidos grandes, que solo se descargan al usarse: visor DXF (three.js, ~1,3 MB),
    // worker de pdf.js (~1,3 MB) y ECharts (~600 kB). El presupuesto que importa es el JS
    // inicial (< 150 kB gzip), que se mide en cada build.
    build: { chunkSizeWarningLimit: 1400 },
    server: {
      port: webPort,
      strictPort: true,
      // El proxy evita CORS y mantiene la cookie en el mismo origen.
      proxy: { "/api": `http://127.0.0.1:${apiPort}` },
    },
    // `vite preview` sirve el build con la misma CSP que la API (una política para todo el origen).
    // `vite dev` no la lleva: React Refresh inyecta un script en línea.
    preview: { port: webPort, strictPort: true, headers: previewSecurityHeaders() },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      css: false,
      restoreMocks: true,
      unstubGlobals: true,
    },
  };
});
