import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";
import { ZodError } from "zod";
import { config } from "./config.js";
import { httpStatusForPgError, pool } from "./db.js";
import { genRequestId, loggerOptions, REQUEST_ID_HEADER } from "./lib/logging.js";
import { rateLimitOptions, type RateLimits } from "./lib/rate-limit.js";
import { HttpError } from "./lib/request.js";
import { contentSecurityPolicy, REFERRER_POLICY } from "./lib/security-headers.js";
import { closeOnSignals } from "./lib/shutdown.js";
import { startDailyChecks } from "./jobs/daily-checks.js";
import { registerRoutes } from "./routes/index.js";

export interface ServerOptions {
  /** Sustituye los límites de tasa de la configuración (pruebas). */
  rateLimits?: Partial<RateLimits>;
  /** Destino de los logs (pruebas de redacción). */
  logStream?: NodeJS.WritableStream;
}

const production = config.NODE_ENV === "production";

export async function buildServer(options: ServerOptions = {}) {
  const app = Fastify({
    logger: loggerOptions(process.env.LOG_LEVEL ?? config.LOG_LEVEL, options.logStream),
    genReqId: genRequestId,
    bodyLimit: config.CDE_JSON_BODY_LIMIT_KB * 1024,
    trustProxy: config.CDE_TRUST_PROXY,
  });

  // Id de correlación en todas las respuestas, también en las de error y 429.
  app.addHook("onRequest", async (request, reply) => {
    reply.header(REQUEST_ID_HEADER, request.id);
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: contentSecurityPolicy({ production }),
    },
    referrerPolicy: { policy: REFERRER_POLICY },
    // HSTS solo tiene sentido servido por HTTPS (producción).
    strictTransportSecurity: production,
    // Las teselas OSM son imágenes de otro origen: no se exige CORP a lo embebido.
    crossOriginEmbedderPolicy: false,
  });

  await app.register(cookie, { secret: config.CDE_COOKIE_SECRET });

  const limits: RateLimits = {
    enabled: config.CDE_RATE_LIMIT_ENABLED,
    windowMs: 60_000,
    general: config.CDE_RATE_LIMIT_MAX,
    persona: config.CDE_RATE_LIMIT_PERSONA_MAX,
    upload: config.CDE_RATE_LIMIT_UPLOAD_MAX,
    ...options.rateLimits,
  };
  if (limits.enabled) await app.register(rateLimit, rateLimitOptions(limits));

  // El manejador de errores debe declararse ANTES de registrar los modulos de rutas:
  // en Fastify cada plugin hereda el manejador vigente en el momento de registrarse.
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof HttpError) return reply.code(error.status).send({ error: error.message });
    if (error instanceof ZodError)
      return reply.code(400).send({ error: "Datos inválidos", details: error.issues });
    const mapped = httpStatusForPgError(error);
    if (mapped) return reply.code(mapped.status).send({ error: mapped.message });
    // Errores 4xx propios de Fastify (JSON mal formado, cuerpo vacio, tipo no admitido...).
    const statusCode = (error as { statusCode?: number }).statusCode;
    if (statusCode === 429) {
      return reply.code(429).send({ error: (error as Error).message });
    }
    if (statusCode === 413) {
      return reply.code(413).send({ error: "El cuerpo de la petición es demasiado grande" });
    }
    if (statusCode && statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send({ error: "Solicitud inválida" });
    }
    app.log.error(error);
    return reply.code(500).send({ error: "Error interno" });
  });

  app.get("/api/health", async () => {
    await pool.query("select 1");
    return { status: "ok", authMode: config.CDE_AUTH_MODE };
  });

  await registerRoutes(app);

  return app;
}

if (process.argv[1]?.endsWith("server.ts")) {
  const app = await buildServer();
  closeOnSignals(app, pool);
  // "::" escucha en IPv4 e IPv6: en Windows `localhost` resuelve primero a ::1 y,
  // si solo se escucha en IPv4, cada peticion pierde ~200 ms en el reintento.
  await app.listen({ port: config.API_PORT, host: "::" });
  // Vencimientos, avisos de vigencia y propuestas de estatus (R3.3). El temporizador no
  // retiene el proceso: se apaga con la API.
  startDailyChecks(app.log);
}
