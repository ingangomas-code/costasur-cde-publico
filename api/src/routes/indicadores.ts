import type {
  ArquitecturaPanel,
  ControlObrasPanel,
  IccFormula,
  IndicatorValue,
  SupervisorSuggestion,
  SupervisorSuggestionResponse,
} from "@cde/shared";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import { z } from "zod";
import { withUser } from "../db.js";
import { requireUser } from "../lib/request.js";

// Paneles de indicadores de los departamentos (migración 0055). Las funciones app.*_panel
// deciden quién los ve y con qué alcance: Administración General (jefe de todos) y el jefe de
// Control de Obras ven el departamento; cada supervisor, sus obras. Las metas y la fórmula
// provisional del ICC salen de kb.settings («indicadores»); lo que no tiene fórmula llega null.

type Goals = Record<string, number>;

async function goalsOf(db: PoolClient, department: "control_obras" | "arquitectura") {
  const result = await db.query<{ goals: Goals | null }>(
    "select value -> $1 -> 'metas' as goals from kb.settings where key = 'indicadores'",
    [department],
  );
  return result.rows[0]?.goals ?? {};
}

interface IccSetting {
  ventana_dias?: number;
  pesos?: { hallazgos_en_plazo?: number; inspecciones_sin_hallazgo?: number; cartel?: number };
}

async function iccFormulaOf(db: PoolClient): Promise<IccFormula | null> {
  const result = await db.query<{ icc: IccSetting | null }>(
    "select value -> 'control_obras' -> 'icc' as icc from kb.settings where key = 'indicadores'",
  );
  const icc = result.rows[0]?.icc;
  if (!icc) return null;
  return {
    windowDays: icc.ventana_dias ?? 180,
    weights: {
      findingsOnTime: icc.pesos?.hallazgos_en_plazo ?? 50,
      cleanInspections: icc.pesos?.inspecciones_sin_hallazgo ?? 30,
      sign: icc.pesos?.cartel ?? 20,
    },
  };
}

const withGoals = (indicators: { code: string; value: number | null }[], goals: Goals) =>
  indicators.map((i): IndicatorValue => ({
    code: i.code,
    value: i.value === null ? null : Number(i.value),
    goal: goals[i.code] ?? null,
  }));

const sectorQuery = z.object({ sector: z.string().regex(/^[a-z0-9-]{2,60}$/) });

export async function indicadoresRoutes(app: FastifyInstance) {
  app.get("/api/indicadores/control-obras", async (request): Promise<ControlObrasPanel> => {
    const userId = requireUser(request);
    return withUser(userId, async (db) => {
      const panel = (
        await db.query<{ panel: ControlObrasPanel }>("select app.control_obras_panel() as panel")
      ).rows[0]!.panel;
      return {
        ...panel,
        indicators: withGoals(panel.indicators, await goalsOf(db, "control_obras")),
        iccFormula: await iccFormulaOf(db),
      };
    });
  });

  // ¿A quién le toca la obra nueva? El CDE propone según el sector y la carga; no asigna.
  // Solo el jefe de Control de Obras y Administración General (403 a los demás supervisores).
  app.get(
    "/api/indicadores/control-obras/asignacion",
    async (request): Promise<SupervisorSuggestionResponse> => {
      const userId = requireUser(request);
      const { sector } = sectorQuery.parse(request.query);
      const suggestions = await withUser(userId, async (db) => {
        const result = await db.query<SupervisorSuggestion>(
          "select * from app.suggest_supervisor($1)",
          [sector],
        );
        return result.rows;
      });
      return { suggestions };
    },
  );

  app.get("/api/indicadores/arquitectura", async (request): Promise<ArquitecturaPanel> => {
    const userId = requireUser(request);
    return withUser(userId, async (db) => {
      const panel = (
        await db.query<{ panel: ArquitecturaPanel }>("select app.arquitectura_panel() as panel")
      ).rows[0]!.panel;
      return {
        ...panel,
        indicators: withGoals(panel.indicators, await goalsOf(db, "arquitectura")),
      };
    });
  });
}
