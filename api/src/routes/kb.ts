import type {
  DensityCheck,
  DensityResponse,
  NormDocument,
  NormDocumentsResponse,
  Infraction,
  InfractionsResponse,
  NormFragmentHit,
  NormSearchResponse,
  SectorResponse,
  SectorRule,
  SectorsResponse,
} from "@cde/shared";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { contentDisposition } from "../storage/names.js";
import { z } from "zod";
import { withUser } from "../db.js";
import { HttpError, requireUser } from "../lib/request.js";

// Base de conocimiento normativa (ADR 0008): lectura para cualquier usuario con sesión.
// La usan las pantallas, el takeoff y los agentes; nadie escribe por la API.

const SECTOR_SQL = `
  select s.*, t.description as typology_description
  from kb.sector_rules s
  join kb.typologies t on t.code = s.typology
`;

const SEARCH_SQL = `
  with q as (select websearch_to_tsquery('spanish', kb.unaccent_i($1)) as query)
  select f.id, f.document_code, d.title as document_title, f.section, f.title, f.page,
         ts_headline('spanish', f.body, q.query,
           'StartSel=«, StopSel=», MaxWords=40, MinWords=15, MaxFragments=2') as excerpt,
         round(ts_rank(f.tsv, q.query)::numeric, 4)::float as rank
  from kb.norm_fragments f
  join kb.norm_documents d on d.code = f.document_code
  cross join q
  where f.tsv @@ q.query
  order by d.prevails desc, ts_rank(f.tsv, q.query) desc, f.id
  limit $2
`;

const searchQuery = z.object({
  q: z.string().trim().min(2, "Escribe al menos 2 caracteres").max(200),
  limit: z.coerce.number().int().min(1).max(20).default(8),
});

const sectorParams = z.object({ id: z.string().regex(/^[a-z0-9-]{2,60}$/) });

const area = z.number().nonnegative().max(10_000_000).nullable().optional();
const densityBody = z.object({
  lotAreaM2: z.number().positive().max(10_000_000),
  footprintM2: area,
  totalConstructionM2: area,
  greenAreaM2: area,
  pavingAreaM2: area,
  lots: z.number().int().min(1).max(4).default(1),
});

// PDF oficiales y plantillas en blanco: viven versionados en fixtures/costasur (sin datos
// personales; ver fixtures/costasur/README.md). La ruta del archivo sale de kb.norm_documents.
const FIXTURES_DIR =
  process.env.CDE_FIXTURES_DIR ??
  fileURLToPath(new URL("../../../fixtures/costasur/", import.meta.url));

const DOCUMENTS_SQL = `
  select code, version, title, effective_from::text as effective_from, supersedes, prevails,
         case when file_path like 'plantillas/%' then 'plantilla' else 'normativa' end as kind
  from kb.norm_documents
  order by prevails desc, kind, code
`;

const documentParams = z.object({ code: z.string().regex(/^[A-Z0-9.-]{2,60}$/) });

export async function kbRoutes(app: FastifyInstance) {
  app.get("/api/kb/documentos", async (request): Promise<NormDocumentsResponse> => {
    const userId = requireUser(request);
    const documents = await withUser(userId, async (db) => {
      const result = await db.query<NormDocument>(DOCUMENTS_SQL);
      return result.rows;
    });
    return { documents };
  });

  app.get("/api/kb/documentos/:code/archivo", async (request, reply) => {
    const userId = requireUser(request);
    const { code } = documentParams.parse(request.params);
    const doc = await withUser(userId, async (db) => {
      const result = await db.query<{ file_path: string }>(
        "select file_path from kb.norm_documents where code = $1",
        [code],
      );
      return result.rows[0];
    });
    if (!doc) throw new HttpError(404, "El documento no existe");
    const root = resolve(FIXTURES_DIR);
    const path = resolve(root, doc.file_path);
    if (!path.startsWith(root + sep) || !path.toLowerCase().endsWith(".pdf")) {
      throw new HttpError(404, "El documento no existe");
    }
    const info = await stat(path).catch(() => null);
    if (!info) throw new HttpError(404, "El archivo no está disponible");
    const filename = path.slice(path.lastIndexOf(sep) + 1);
    return reply
      .header("Content-Type", "application/pdf")
      .header("Content-Length", info.size)
      .header("Content-Disposition", contentDisposition("inline", filename))
      .header("Cache-Control", "private, max-age=3600")
      .header("X-Content-Type-Options", "nosniff")
      .send(createReadStream(path));
  });

  app.get("/api/kb/buscar", async (request): Promise<NormSearchResponse> => {
    const userId = requireUser(request);
    const { q, limit } = searchQuery.parse(request.query);
    const hits = await withUser(userId, async (db) => {
      const result = await db.query<NormFragmentHit>(SEARCH_SQL, [q, limit]);
      return result.rows;
    });
    return { hits };
  });

  app.get("/api/kb/sectores", async (request): Promise<SectorsResponse> => {
    const userId = requireUser(request);
    const sectors = await withUser(userId, async (db) => {
      const result = await db.query<SectorRule>(`${SECTOR_SQL} order by s.name`);
      return result.rows;
    });
    return { sectors };
  });

  app.get("/api/kb/sectores/:id", async (request): Promise<SectorResponse> => {
    const userId = requireUser(request);
    const { id } = sectorParams.parse(request.params);
    const sector = await withUser(userId, async (db) => {
      const result = await db.query<SectorRule>(`${SECTOR_SQL} where s.id = $1`, [id]);
      return result.rows[0];
    });
    if (!sector) throw new HttpError(404, "El sector no existe");
    return { sector };
  });

  app.get("/api/kb/infracciones", async (request): Promise<InfractionsResponse> => {
    const userId = requireUser(request);
    return withUser(userId, async (db) => {
      const items = await db.query<Infraction>(
        "select * from kb.infractions order by section, code",
      );
      const rules = await db.query<{ value: InfractionsResponse["rules"] }>(
        "select value from kb.settings where key = 'infracciones'",
      );
      return { infractions: items.rows, rules: rules.rows[0]?.value ?? emptyRules };
    });
  });

  app.post("/api/kb/evaluar-densidad", async (request): Promise<DensityResponse> => {
    const userId = requireUser(request);
    const input = densityBody.parse(request.body);
    const checks = await withUser(userId, async (db) => {
      const result = await db.query<DensityCheck>(
        "select * from app.evaluate_density($1, $2, $3, $4, $5, $6)",
        [
          input.lotAreaM2,
          input.footprintM2 ?? null,
          input.totalConstructionM2 ?? null,
          input.greenAreaM2 ?? null,
          input.pavingAreaM2 ?? null,
          input.lots,
        ],
      );
      return result.rows;
    });
    return { checks, hasWarnings: checks.some((c) => c.result === "aviso") };
  });
}

const emptyRules: InfractionsResponse["rules"] = {
  reincidencia_factor: 2,
  plazo_pago_dias_habiles: 5,
  nota: "",
};
