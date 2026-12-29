// Asistentes de IA (R5, ADR 0013) con Claude simulado: ninguna prueba llama a la API real ni
// necesita la clave. Se prueba lo que es del CDE: permisos, tope de gasto, registro de uso,
// citas verificadas, herramientas con la identidad del propietario y borradores privados.
import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import type {
  AiTakeoffReview,
  AiTakeoffReviewState,
  AssistantReply,
  OwnerDraft,
} from "@cde/shared";
import { setAiCreateForTests, type AiMessage, type CreateParams } from "../src/ai/claude.js";
import { config } from "../src/config.js";
import {
  P,
  adminQuery,
  openHarness,
  propertyIdOf,
  registerDoc,
  type Harness,
} from "./projects.harness.js";

let h: Harness;
let project: string;

const usage = {
  input_tokens: 1200,
  output_tokens: 300,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
};

function message(content: unknown[], stop_reason = "end_turn"): AiMessage {
  return {
    id: "msg_prueba",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content,
    stop_reason,
    stop_sequence: null,
    usage,
  } as unknown as AiMessage;
}

before(async () => {
  h = await openHarness();
  const created = await h.call(P.owner, "POST", "/api/projects", {
    propertyId: await propertyIdOf(h, "DEMO-LOTE-006"),
    title: "Villa para revisión asistida",
    projectType: "obra_nueva",
    architectEmail: "architect.demo@costasur.com",
  });
  project = (created.body.project as { id: string }).id;
  const { versionId } = await registerDoc(h, P.architect, project, "autorizacion", "Carta");
  await h.call(P.review, "POST", `/api/projects/${project}/reviews`, {
    documentVersionId: versionId,
    stage: "autorizacion",
    decision: "aprobado",
    comment: "Conforme",
  });
  const saved = await h.call(P.architect, "PATCH", `/api/projects/${project}/formulario`, {
    data: {
      area_solar_m2: 1200,
      huella_m2: 700,
      construccion_total_m2: 900,
      niveles: 2,
      retiro_frontal_m: 2,
    },
  });
  assert.equal(saved.statusCode, 200, JSON.stringify(saved.body));
});
afterEach(() => setAiCreateForTests(null));
after(async () => {
  await h.close();
});

describe("estado de la IA", () => {
  it("sin clave ni simulación, apagada; las acciones responden 503", async () => {
    const key = config.ANTHROPIC_API_KEY;
    config.ANTHROPIC_API_KEY = undefined; // como un servidor sin clave
    try {
      const status = await h.call(P.owner, "GET", "/api/ia/estado");
      assert.equal(status.body.enabled, false);
      const ask = await h.call(P.owner, "POST", "/api/asistente/mensajes", {
        messages: [{ role: "user", text: "Hola" }],
      });
      assert.equal(ask.statusCode, 503);
    } finally {
      config.ANTHROPIC_API_KEY = key;
    }
  });

  it("con clave, dentro de las pruebas nunca se llama a la IA real", async () => {
    const key = config.ANTHROPIC_API_KEY;
    config.ANTHROPIC_API_KEY = "sk-ant-prueba-no-valida";
    try {
      const res = await h.call(P.owner, "POST", "/api/asistente/mensajes", {
        messages: [{ role: "user", text: "Hola" }],
      });
      assert.equal(res.statusCode, 503);
      assert.match(String(res.body.error), /no llaman a la IA real/);
    } finally {
      config.ANTHROPIC_API_KEY = key;
    }
  });
});

describe("R5.1 · revisión asistida del takeoff", () => {
  it("solo Arquitectura la pide; las citas inventadas se descartan; queda el uso", async () => {
    let sent: CreateParams | null = null;
    let realId = "ninguno";
    setAiCreateForTests(async (params) => {
      sent = params;
      const prompt = String(params.messages[0]!.content);
      const real = prompt.match(/\[([a-z0-9-]+)\]/)?.[1] ?? "ninguno";
      realId = real;
      return message([
        {
          type: "text",
          text: JSON.stringify({
            summary: "Revisar primero la ocupación.",
            items: [
              {
                rule: "ocupacion",
                observation: "Huella de 700 m² en 1200 m².",
                explanation: "Supera la ocupación del sector.",
                severity: "aviso",
                citations: [real, "articulo-inventado"],
              },
              { rule: "x", observation: "y", explanation: "z", severity: "aprobar", citations: [] },
            ],
          }),
        },
      ]);
    });
    const url = `/api/projects/${project}/ia/revision-takeoff`;
    assert.equal((await h.call(P.owner, "POST", url)).statusCode, 403);
    const res = await h.call(P.review, "POST", url);
    assert.equal(res.statusCode, 201, JSON.stringify(res.body));
    const review = res.body as unknown as AiTakeoffReview;
    assert.equal(review.items.length, 1, "una severidad desconocida («aprobar») no pasa");
    assert.notEqual(realId, "ninguno", "el takeoff con avisos envía fragmentos de la normativa");
    assert.deepEqual(
      review.items[0]!.citations.map((c) => c.id),
      [realId],
      "queda solo la cita real",
    );
    assert.ok(sent, "se llamó al modelo");
    const params = sent as unknown as CreateParams;
    assert.equal(params.model, "claude-opus-5-5", "la revisión usa Opus (precisión)");
    assert.equal(params.fallbacks, "default");
    assert.match(String(params.messages[0]!.content), /FORMULARIO 01.01/);
    assert.match(
      String(params.messages[0]!.content),
      /debe ser > 15|debe ser >= 15|debe ser <= /,
      "la comparación llega al revisor",
    );

    const state = (await h.call(P.review, "GET", url)).body as unknown as AiTakeoffReviewState;
    assert.equal(state.latest?.id, review.id);
    assert.equal(state.can_request, true);
    const owner = (await h.call(P.owner, "GET", url)).body as unknown as AiTakeoffReviewState;
    assert.equal(owner.latest, null, "el propietario no ve el apoyo interno");
    const [row] = await adminQuery<{ n: number }>(
      h,
      "select count(*)::int as n from public.ai_usage where feature = 'revision_takeoff' and project_id = $1",
      [project],
    );
    assert.equal(row!.n, 1);
  });

  it("tope diario: al alcanzarlo responde 429 sin llamar al modelo", async () => {
    let calls = 0;
    setAiCreateForTests(async () => {
      calls++;
      return message([{ type: "text", text: '{"summary":"ok","items":[]}' }]);
    });
    const previous = config.CDE_AI_DAILY_USD;
    config.CDE_AI_DAILY_USD = 0.000001;
    try {
      const res = await h.call(P.review, "POST", `/api/projects/${project}/ia/revision-takeoff`);
      assert.equal(res.statusCode, 429);
      assert.equal(calls, 0);
    } finally {
      config.CDE_AI_DAILY_USD = previous;
    }
  });
});

describe("R5.2 · asistente del propietario", () => {
  it("usa sus herramientas con la identidad del propietario y deja un borrador privado", async () => {
    let step = 0;
    const models: string[] = [];
    setAiCreateForTests(async (params) => {
      models.push(params.model);
      step++;
      if (step === 1) {
        return message(
          [{ type: "tool_use", id: "t1", name: "mis_propiedades", input: {} }],
          "tool_use",
        );
      }
      if (step === 2) {
        return message(
          [
            {
              type: "tool_use",
              id: "t2",
              name: "preparar_borrador",
              input: {
                codigo_propiedad: "DEMO-LOTE-006",
                tipo: "paisajismo",
                titulo: "Jardín frontal",
                notas: "Plantar palmas; preparar plano de paisajismo.",
              },
            },
            {
              type: "tool_use",
              id: "t3",
              name: "preparar_borrador",
              input: {
                codigo_propiedad: "CDE-AJENA",
                tipo: "obra_nueva",
                titulo: "Ajena",
                notas: "x",
              },
            },
          ],
          "tool_use",
        );
      }
      return message([
        { type: "text", text: "Le dejé un borrador. Usted decide si abre el trámite." },
      ]);
    });
    const res = await h.call(P.owner, "POST", "/api/asistente/mensajes", {
      messages: [{ role: "user", text: "Quiero arreglar el jardín de mi lote" }],
    });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    const reply = res.body as unknown as AssistantReply;
    assert.match(reply.reply, /Usted decide/);
    assert.deepEqual([...new Set(models)], ["claude-sonnet-5-5"], "el chat usa Sonnet");
    assert.equal(reply.drafts.length, 1, "la propiedad ajena no genera borrador");
    assert.equal(reply.drafts[0]!.property_code, "DEMO-LOTE-006");

    const mine = (await h.call(P.owner, "GET", "/api/asistente/borradores")).body
      .drafts as OwnerDraft[];
    assert.equal(mine.length, 1);
    const admin = (await h.call(P.admin, "GET", "/api/asistente/borradores")).body
      .drafts as OwnerDraft[];
    assert.equal(admin.length, 0, "Costasur no ve los borradores");
    assert.equal(
      (await h.call(P.admin, "POST", `/api/asistente/borradores/${mine[0]!.id}/descartar`))
        .statusCode,
      404,
    );
    assert.equal(
      (await h.call(P.owner, "POST", `/api/asistente/borradores/${mine[0]!.id}/descartar`))
        .statusCode,
      200,
    );
    const [used] = await adminQuery<{ n: number }>(
      h,
      "select count(*)::int as n from public.ai_usage where feature = 'asistente' and profile = 'propietario'",
    );
    assert.equal(used!.n, 3, "una fila de uso por llamada al modelo");
  });

  it("valida el historial (el último mensaje es de la persona)", async () => {
    setAiCreateForTests(async () => message([{ type: "text", text: "hola" }]));
    const body = { messages: [{ role: "user", text: "Hola" }] };
    assert.equal((await h.call(P.review, "POST", "/api/asistente/mensajes", body)).statusCode, 200);
    assert.equal(
      (await h.call(P.owner, "POST", "/api/asistente/mensajes", { messages: [] })).statusCode,
      400,
    );
    assert.equal(
      (
        await h.call(P.owner, "POST", "/api/asistente/mensajes", {
          messages: [{ role: "assistant", text: "Hola" }],
        })
      ).statusCode,
      400,
    );
  });

  it("un rechazo del modelo se informa sin inventar respuesta", async () => {
    setAiCreateForTests(async () => message([], "refusal"));
    const res = await h.call(P.owner, "POST", "/api/asistente/mensajes", {
      messages: [{ role: "user", text: "Algo" }],
    });
    assert.equal(res.statusCode, 422);
  });
});
