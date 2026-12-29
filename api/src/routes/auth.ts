import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { identity } from "../auth.js";
import { config } from "../config.js";
import { withUser } from "../db.js";

export async function authRoutes(app: FastifyInstance) {
  // Usuario actual: perfil + roles activos (o null sin sesion).
  app.get("/api/me", async (request) => {
    const userId = identity.resolve(request);
    if (!userId) return { me: null, authMode: config.CDE_AUTH_MODE };
    const me = await withUser(
      userId,
      async (db) => (await db.query("select app.me() as me")).rows[0].me,
    );
    return { me, authMode: config.CDE_AUTH_MODE };
  });

  if (config.CDE_AUTH_MODE !== "persona") return;

  // Selector de persona (solo modo persona): lista, entra y sale.
  app.get("/api/auth/personas", async () => ({
    personas: await withUser(
      null,
      async (db) => (await db.query("select app.list_demo_personas() as p")).rows[0].p,
    ),
  }));

  app.post("/api/auth/persona", async (request, reply) => {
    const { userId } = z.object({ userId: z.uuid() }).parse(request.body);
    const exists = await withUser(
      null,
      async (db) =>
        (
          await db.query(
            "select 1 from jsonb_array_elements(app.list_demo_personas()) p where p->>'id' = $1",
            [userId],
          )
        ).rowCount,
    );
    if (!exists) return reply.code(404).send({ error: "Persona no disponible" });
    identity.signIn?.(reply, userId);
    return { ok: true };
  });

  app.post("/api/auth/logout", async (_request, reply) => {
    identity.signOut?.(reply);
    return { ok: true };
  });
}
