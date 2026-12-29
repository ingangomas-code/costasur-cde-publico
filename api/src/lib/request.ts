import type { FastifyRequest } from "fastify";
import { identity } from "../auth.js";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Exige sesion y devuelve el id del usuario actual. */
export function requireUser(request: FastifyRequest): string {
  const userId = identity.resolve(request);
  if (!userId) throw new HttpError(401, "Sesión requerida");
  return userId;
}
