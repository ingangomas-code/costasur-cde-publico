import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { FastifyReply, FastifyRequest } from "fastify";

/** Cabecera de correlación: se acepta la del proxy si es razonable y siempre se devuelve. */
export const REQUEST_ID_HEADER = "x-request-id";
const SAFE_REQUEST_ID = /^[A-Za-z0-9._:-]{1,64}$/;

export function genRequestId(request: IncomingMessage): string {
  const incoming = request.headers[REQUEST_ID_HEADER];
  return typeof incoming === "string" && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
}

/** Lo que se registra nunca incluye cookies ni la identidad del modo persona. */
const REDACTED_PATHS = [
  "req.headers.cookie",
  "req.headers.authorization",
  'req.headers["x-cde-user"]',
  'res.headers["set-cookie"]',
  "headers.cookie",
  "headers.authorization",
  'headers["x-cde-user"]',
  'headers["set-cookie"]',
  "cookie",
  "cookies",
];

function pathOf(url: string): string {
  const index = url.indexOf("?");
  return index === -1 ? url : url.slice(0, index);
}

/**
 * Opciones de pino: JSON estructurado, `reqId` en cada línea y peticiones registradas sin
 * cabeceras ni querystring (los filtros de búsqueda pueden llevar nombres de personas).
 */
export function loggerOptions(level: string, stream?: NodeJS.WritableStream) {
  return {
    level,
    ...(stream ? { stream } : {}),
    redact: { paths: REDACTED_PATHS, censor: "[redactado]" },
    serializers: {
      req(request: FastifyRequest) {
        return { method: request.method, path: pathOf(request.url), remoteAddress: request.ip };
      },
      res(reply: Pick<FastifyReply, "statusCode">) {
        return { statusCode: reply.statusCode };
      },
    },
  };
}
