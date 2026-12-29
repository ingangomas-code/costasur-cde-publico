import type { AssignmentStatus, AuthorizationLetter, PendingAssignment } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { withUser } from "../db.js";
import { authorizationLetterPdf } from "../lib/authorization-letter-pdf.js";
import { requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";
import { contentDisposition } from "../storage/index.js";

// Encargos (migración 0085): abrir el proyecto desde el perfil del propietario es la
// autorización; el profesional acepta o rechaza el encargo. Reglas en las funciones app.*.

const acceptSchema = z.object({ license: z.string().trim().max(40).nullish() });
const declineSchema = z.object({ note: z.string().trim().max(1000).nullish() });

async function status(db: pg.PoolClient, projectId: string): Promise<AssignmentStatus> {
  return (
    await db.query<{ s: AssignmentStatus }>("select app.assignment_status($1) as s", [projectId])
  ).rows[0]!.s;
}

export async function assignmentRoutes(app: FastifyInstance) {
  app.get("/api/encargos", async (request) => {
    const userId = requireUser(request);
    const items = await withUser(
      userId,
      async (db) =>
        (
          await db.query<{ items: PendingAssignment[] }>(
            "select app.my_pending_assignments() as items",
          )
        ).rows[0]!.items,
    );
    return { items };
  });

  app.get("/api/projects/:id/encargo", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, (db) => status(db, id));
  });

  app.post("/api/projects/:id/encargo/aceptar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { license } = acceptSchema.parse(request.body ?? {});
    return withUser(userId, async (db) => {
      const project = (
        await db.query<{ id: string; phase: string }>(
          "select id, phase from app.accept_assignment($1, $2)",
          [id, license ?? null],
        )
      ).rows[0]!;
      return { project };
    });
  });

  app.post("/api/projects/:id/encargo/rechazar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { note } = declineSchema.parse(request.body ?? {});
    return withUser(userId, async (db) => {
      await db.query("select app.decline_assignment($1, $2)", [id, note ?? null]);
      return { ok: true };
    });
  });

  // Carta de autorización generada en el CDE con lo que el propietario indicó al abrir.
  app.get("/api/projects/:id/autorizacion/carta.pdf", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const data = await withUser(
      userId,
      async (db) =>
        (
          await db.query<{ c: AuthorizationLetter }>("select app.authorization_letter($1) as c", [
            id,
          ])
        ).rows[0]!.c,
    );
    const bytes = await authorizationLetterPdf(data);
    return reply
      .header("Content-Type", "application/pdf")
      .header(
        "Content-Disposition",
        contentDisposition("attachment", `Carta_autorizacion_${data.project_code}.pdf`),
      )
      .header("Cache-Control", "private, no-store")
      .header("X-Content-Type-Options", "nosniff")
      .send(Buffer.from(bytes));
  });
}
