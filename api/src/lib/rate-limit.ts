import type { RateLimitPluginOptions } from "@fastify/rate-limit";
import type { FastifyRequest } from "fastify";

/**
 * Límites de tasa por IP y por «cubeta», en una ventana de un minuto:
 * - persona: POST /api/auth/persona (el selector sin contraseña es lo más fácil de abusar).
 * - upload: cualquier petición multipart (subidas de documentos y versiones).
 * - general: el resto de /api.
 * Cada cubeta tiene su propio contador, así que subir archivos no gasta el cupo de navegar.
 * /api/health no se limita (sondas de Docker y del orquestador).
 */
export interface RateLimits {
  enabled: boolean;
  windowMs: number;
  general: number;
  persona: number;
  upload: number;
}

export type RateBucket = "general" | "persona" | "upload";

function pathOf(url: string): string {
  const index = url.indexOf("?");
  return index === -1 ? url : url.slice(0, index);
}

export function rateBucket(
  request: Pick<FastifyRequest, "method" | "url" | "headers">,
): RateBucket {
  if (request.method === "POST" && pathOf(request.url) === "/api/auth/persona") return "persona";
  const type = request.headers["content-type"];
  if (typeof type === "string" && type.toLowerCase().startsWith("multipart/")) return "upload";
  return "general";
}

export function rateLimitOptions(limits: RateLimits): RateLimitPluginOptions {
  return {
    global: true,
    timeWindow: limits.windowMs,
    allowList: (request) => pathOf(request.url) === "/api/health",
    keyGenerator: (request) => `${rateBucket(request)}|${request.ip}`,
    max: (_request, key) => {
      const bucket = key.slice(0, key.indexOf("|")) as RateBucket;
      return limits[bucket];
    },
    errorResponseBuilder: (_request, context) => {
      const error = new Error(
        `Demasiadas solicitudes. Espera ${Math.ceil(context.ttl / 1000)} s e inténtalo de nuevo.`,
      ) as Error & { statusCode: number };
      error.statusCode = context.statusCode;
      return error;
    },
  };
}
