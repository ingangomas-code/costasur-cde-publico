import type { FastifyReply, FastifyRequest } from "fastify";
import { config } from "./config.js";

/**
 * Adaptador de identidad. El resto de la API solo conoce `identity.resolve(req)`;
 * reemplazar el modo `persona` por autenticacion real (sesiones, SSO) no toca los modulos.
 */
export interface IdentityProvider {
  /** Devuelve el id del usuario actual o null si no hay sesion. */
  resolve(request: FastifyRequest): string | null;
  /** Inicia sesion como un usuario (modo persona). */
  signIn?(reply: FastifyReply, userId: string): void;
  signOut?(reply: FastifyReply): void;
}

const COOKIE = "cde_persona";

/** node:test fija NODE_TEST_CONTEXT en los procesos de prueba; fuera de ellos, opt-in explícito. */
const identityHeaderEnabled = config.CDE_IDENTITY_HEADER || Boolean(process.env.NODE_TEST_CONTEXT);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** MVP: el selector de persona fija una cookie firmada; no hay contrasena. SOLO para uso local. */
const personaIdentity: IdentityProvider = {
  resolve(request) {
    const signed = request.cookies[COOKIE];
    if (signed) {
      const unsigned = request.unsignCookie(signed);
      if (unsigned.valid && unsigned.value && UUID.test(unsigned.value)) return unsigned.value;
    }
    // Cabecera de apoyo SOLO para pruebas automáticas (runner de node:test) o si se activa
    // explícitamente con CDE_IDENTITY_HEADER=true. Sin esto, cualquiera que alcance la API
    // podría suplantar a cualquier usuario (también a los no demo) con un UUID.
    if (identityHeaderEnabled) {
      const header = request.headers["x-cde-user"];
      if (typeof header === "string" && UUID.test(header)) return header;
    }
    return null;
  },
  signIn(reply, userId) {
    reply.setCookie(COOKIE, userId, {
      path: "/",
      signed: true,
      httpOnly: true,
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 30,
    });
  },
  signOut(reply) {
    reply.clearCookie(COOKIE, { path: "/" });
  },
};

export const identity: IdentityProvider =
  config.CDE_AUTH_MODE === "persona"
    ? personaIdentity
    : {
        // Punto de enganche de la autenticacion real (fase final del plan).
        resolve() {
          throw new Error("CDE_AUTH_MODE=session todavia no esta implementado");
        },
      };
