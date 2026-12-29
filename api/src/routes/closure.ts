import { CLOSURE_RESULTS, type ClosureCertificateData, type ClosureStatus } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { config } from "../config.js";
import { withUser } from "../db.js";
import { certificatePdf } from "../lib/certificate-pdf.js";
import { HttpError, requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";
import { contentDisposition } from "../storage/index.js";

// Cierre de obra (R4.1, migración 0069). Las reglas viven en app.request_closure,
// app.record_debris_inspection y app.close_works.

const debrisSchema = z.object({
  on: z.iso.date(),
  result: z.enum(["conforme", "no_conforme"]).default("conforme"),
  note: z.string().trim().max(1000).nullish(),
});
const noteSchema = z.object({ note: z.string().trim().max(1000).nullish() });
// [0084] Verificación de cierre (11 puntos) y Certificado de Terminación de Obra.
const verificationSchema = z.object({
  inspectedOn: z.iso.date().nullish(),
  note: z.string().trim().max(2000).nullish(),
  items: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(40),
        result: z.enum(CLOSURE_RESULTS).nullish(),
        note: z.string().trim().max(1000).nullish(),
      }),
    )
    .max(40),
});
const TOKEN = /^[0-9a-f]{32}$/;
const tokenParams = z.object({ token: z.string() });

const verifyUrl = (token: string) =>
  `${config.CDE_PUBLIC_URL.replace(/\/+$/, "")}/verificar/certificado/${token}`;

async function status(db: pg.PoolClient, projectId: string): Promise<ClosureStatus> {
  return (await db.query<{ s: ClosureStatus }>("select app.closure_status($1) as s", [projectId]))
    .rows[0]!.s;
}

export async function closureRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/cierre", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, (db) => status(db, id));
  });

  // El contratista (o quien tramita) pide el cierre: el expediente pasa a «cierre».
  app.post("/api/projects/:id/cierre", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const result = await withUser(userId, async (db) => {
      await db.query("select app.request_closure($1)", [id]);
      return status(db, id);
    });
    return reply.code(201).send(result);
  });

  app.post("/api/projects/:id/cierre/escombros", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = debrisSchema.parse(request.body);
    return withUser(userId, async (db) => {
      await db.query("select app.record_debris_result($1, $2, $3, $4)", [
        id,
        input.on,
        input.result,
        input.note ?? null,
      ]);
      return status(db, id);
    });
  });

  // [0084] Control de Obras guarda la verificación de 11 puntos (borrador de la ronda en curso).
  app.put("/api/projects/:id/cierre/verificacion", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = verificationSchema.parse(request.body);
    return withUser(userId, async (db) => {
      await db.query("select app.save_closure_verification($1, $2::jsonb, $3, $4)", [
        id,
        JSON.stringify(input.items),
        input.inspectedOn ?? null,
        input.note ?? null,
      ]);
      return status(db, id);
    });
  });

  // El inspector firma: conforme → al jefe; no conforme → lista de pendientes.
  app.post("/api/projects/:id/cierre/verificacion/firmar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, async (db) => {
      await db.query("select app.sign_closure_verification($1)", [id]);
      return status(db, id);
    });
  });

  // El jefe de Control de Obras emite el certificado: el expediente se archiva.
  app.post("/api/projects/:id/cierre/certificado", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { note } = noteSchema.parse(request.body ?? {});
    return withUser(userId, async (db) => {
      await db.query("select app.issue_closure_certificate($1, $2)", [id, note ?? null]);
      return status(db, id);
    });
  });

  app.get("/api/projects/:id/cierre/certificado.pdf", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const data = await withUser(
      userId,
      async (db) =>
        (
          await db.query<{ c: ClosureCertificateData & { token: string } }>(
            "select app.closure_certificate($1) as c",
            [id],
          )
        ).rows[0]!.c,
    );
    const bytes = await certificatePdf(data, verifyUrl(data.token));
    return reply
      .header("Content-Type", "application/pdf")
      .header(
        "Content-Disposition",
        contentDisposition("attachment", `Certificado_Terminacion_${data.number}.pdf`),
      )
      .header("Cache-Control", "private, no-store")
      .header("X-Content-Type-Options", "nosniff")
      .send(Buffer.from(bytes));
  });

  // Verificación pública del QR del certificado: sin sesión y sin datos del propietario.
  app.get("/api/verificar/certificado/:token", async (request) => {
    const { token } = tokenParams.parse(request.params);
    if (!TOKEN.test(token)) throw new HttpError(404, "El certificado no existe");
    const result = await withUser(
      null,
      async (db) =>
        (
          await db.query<{ c: ClosureCertificateData | null }>(
            "select app.verify_closure_certificate($1) as c",
            [token],
          )
        ).rows[0]?.c ?? null,
    );
    if (!result) throw new HttpError(404, "El certificado no existe");
    return result;
  });

  // Control de Obras cierra: archivo y, si corresponde, el activo pasa a villa.
  app.post("/api/projects/:id/cierre/cerrar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { note } = noteSchema.parse(request.body ?? {});
    return withUser(userId, async (db) => {
      await db.query("select app.close_works($1, $2)", [id, note ?? null]);
      return status(db, id);
    });
  });
}
