import type { NormativeAnalytics } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { withUser } from "../db.js";
import { requireUser } from "../lib/request.js";

// Analítica normativa (R4.5, migración 0073): la calcula app.normative_analytics, que solo
// responde a Administración General y Gobernanza (403 al resto).
export async function analyticsRoutes(app: FastifyInstance) {
  app.get("/api/analitica/normativa", async (request) => {
    const userId = requireUser(request);
    return withUser(userId, async (db) => {
      const raw = (
        await db.query<{ a: NormativeAnalytics }>("select app.normative_analytics() as a")
      ).rows[0]!.a;
      const board = raw.committee_to_board;
      return {
        ...raw,
        committee_to_board: {
          ...board,
          median_days: board.median_days === null ? null : Number(board.median_days),
          p75_days: board.p75_days === null ? null : Number(board.p75_days),
          by_recommendation: board.by_recommendation.map((r) => ({
            ...r,
            median_days: Number(r.median_days),
          })),
        },
      } satisfies NormativeAnalytics;
    });
  });
}
