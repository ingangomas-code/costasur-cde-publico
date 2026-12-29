// Lógica de los asistentes de IA (R5) en casos límite, con Claude simulado: lo que hace el CDE
// alrededor del modelo (permisos, datos ajenos, respuestas rotas, topes, bucles, costo).
import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import type { AiTakeoffReview } from "@cde/shared";
import {
  estimateCostUsd,
  redactContacts,
  setAiCreateForTests,
  type AiMessage,
  type CreateParams,
} from "../src/ai/claude.js";
import { ALL_PROFILES } from "../src/ai/assistant-profiles.js";
import { plainText } from "../src/ai/assistant.js";
import { config } from "../src/config.js";
import {
  DEMO_PROJECT,
  P,
  adminQuery,
  openHarness,
  propertyIdOf,
  registerDoc,
  releaseTestProjects,
  type Harness,
} from "./projects.harness.js";

let h: Harness;
let withForm: string;
let withoutForm: string;

const usage = {
  input_tokens: 2000,
  output_tokens: 500,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
};

function msg(content: unknown[], stop_reason = "end_turn"): AiMessage {
  return {
    id: "msg",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content,
    stop_reason,
    stop_sequence: null,
    usage,
  } as unknown as AiMessage;
}
const text = (t: string) => msg([{ type: "text", text: t }]);
const toolUse = (id: string, name: string, input: unknown) =>
  msg([{ type: "tool_use", id, name, input }], "tool_use");

/** Abre un expediente en anteproyecto (carta aprobada); con o sin Formulario de Entrega. */
async function project(title: string, form: boolean): Promise<string> {
  await releaseTestProjects(h);
  const created = await h.call(P.owner, "POST", "/api/projects", {
    propertyId: await propertyIdOf(h, "DEMO-LOTE-006"),
    title,
    projectType: "obra_nueva",
    architectEmail: "architect.demo@costasur.com",
  });
  const id = (created.body.project as { id: string }).id;
  const { versionId } = await registerDoc(h, P.architect, id, "autorizacion", "Carta");
  await h.call(P.review, "POST", `/api/projects/${id}/reviews`, {
    documentVersionId: versionId,
    stage: "autorizacion",
    decision: "aprobado",
    comment: "Conforme",
  });
  if (form) {
    await h.call(P.architect, "PATCH", `/api/projects/${id}/formulario`, {
      data: { area_solar_m2: 1000, huella_m2: 650, construccion_total_m2: 900, niveles: 3 },
    });
  }
  return id;
}

/** Último resultado de herramienta que el CDE devolvió al modelo. */
function lastToolResult(params: CreateParams): { content: string; is_error?: boolean } {
  const last = params.messages.at(-1)!;
  const blocks = last.content as { type: string; content: string; is_error?: boolean }[];
  return blocks.find((b) => b.type === "tool_result")!;
}

before(async () => {
  h = await openHarness();
  withForm = await project("Lógica IA con formulario", true);
  withoutForm = await project("Lógica IA sin formulario", false);
});
afterEach(() => setAiCreateForTests(null));
after(async () => {
  await h.close();
});

describe("revisor del takeoff: casos límite", () => {
  it("sin Formulario de Entrega responde 409 y no llama al modelo", async () => {
    let calls = 0;
    setAiCreateForTests(async () => {
      calls++;
      return text("{}");
    });
    const res = await h.call(P.review, "POST", `/api/projects/${withoutForm}/ia/revision-takeoff`);
    assert.equal(res.statusCode, 409);
    assert.equal(calls, 0);
  });

  it("una respuesta que no es JSON da 502, pero el gasto queda registrado", async () => {
    setAiCreateForTests(async () => text("Esto no es JSON"));
    const res = await h.call(P.review, "POST", `/api/projects/${withForm}/ia/revision-takeoff`);
    assert.equal(res.statusCode, 502);
    const [row] = await adminQuery<{ n: number }>(
      h,
      "select count(*)::int as n from public.ai_usage where project_id = $1",
      [withForm],
    );
    assert.equal(row!.n, 1, "se pagó la llamada aunque no sirvió");
  });

  it("campos de más, textos enormes y citas repetidas se recortan", async () => {
    setAiCreateForTests(async (params) => {
      const real = String(params.messages[0]!.content).match(/\[([a-z0-9-]+)\]/)?.[1] ?? "x";
      return text(
        JSON.stringify({
          summary: "s".repeat(9000),
          items: Array.from({ length: 60 }, (_, i) => ({
            rule: `regla-${i}`,
            observation: "o".repeat(5000),
            explanation: "e",
            severity: "aviso",
            citations: [real, real, real],
          })),
        }),
      );
    });
    const res = await h.call(P.review, "POST", `/api/projects/${withForm}/ia/revision-takeoff`);
    assert.equal(res.statusCode, 201, JSON.stringify(res.body));
    const review = res.body as unknown as AiTakeoffReview;
    assert.equal(review.summary.length, 4000);
    assert.equal(review.items.length, 40, "como mucho 40 observaciones");
    assert.equal(review.items[0]!.observation.length, 1000);
    assert.ok(review.items[0]!.citations.length <= 1, "sin citas duplicadas");
  });

  it("el prompt lleva datos técnicos y ninguna persona", async () => {
    let prompt = "";
    setAiCreateForTests(async (params) => {
      prompt = String(params.messages[0]!.content);
      return text('{"summary":"ok","items":[]}');
    });
    await h.call(P.review, "POST", `/api/projects/${withForm}/ia/revision-takeoff`);
    assert.match(prompt, /TAKEOFF DEL CDE/);
    assert.doesNotMatch(prompt, /@|owner\.demo|Propietario Demo/, "sin correos ni nombres");
  });

  it("Arquitectura de otro expediente no lo pide", async () => {
    setAiCreateForTests(async () => text('{"summary":"ok","items":[]}'));
    for (const user of [P.architect, P.control, P.electrica, P.legal]) {
      const res = await h.call(user, "POST", `/api/projects/${withForm}/ia/revision-takeoff`);
      assert.equal(res.statusCode, 403, user);
    }
  });
});

describe("asistente del propietario: casos límite", () => {
  it("no tiene ninguna herramienta que abra, someta o cambie un expediente", () => {
    const owner = ALL_PROFILES.find((p) => p.key === "propietario")!;
    assert.deepEqual([...owner.tools].sort(), [
      "buscar_normativa",
      "estado_expediente",
      "mis_propiedades",
      "preparar_borrador",
      "reglas_sector",
    ]);
  });

  it("un expediente ajeno no se revela aunque el modelo lo pida", async () => {
    const seen: CreateParams[] = [];
    setAiCreateForTests(async (params) => {
      seen.push(params);
      return seen.length === 1
        ? toolUse("t1", "estado_expediente", { codigo: "RIOMAR-009-2026-0059" })
        : text("No encuentro ese expediente entre los suyos.");
    });
    const res = await h.call(P.owner, "POST", "/api/asistente/mensajes", {
      messages: [{ role: "user", text: "¿Cómo va el expediente RIOMAR-009-2026-0059?" }],
    });
    assert.equal(res.statusCode, 200);
    const result = lastToolResult(seen[1]!);
    assert.match(result.content, /No encuentro ese expediente/);
    assert.doesNotMatch(result.content, /fase|titulo/);
  });

  it("su propio expediente sí: fase en lenguaje llano y qué le toca", async () => {
    const seen: CreateParams[] = [];
    setAiCreateForTests(async (params) => {
      seen.push(params);
      return seen.length === 1
        ? toolUse("t1", "estado_expediente", { codigo: "CDE-DEMO-001" })
        : text("Su obra está activa.");
    });
    await h.call(P.owner, "POST", "/api/asistente/mensajes", {
      messages: [{ role: "user", text: "¿Cómo va mi obra?" }],
    });
    const data = JSON.parse(lastToolResult(seen[1]!).content) as { fase: string; codigo: string };
    assert.equal(data.codigo, "CDE-DEMO-001");
    assert.equal(data.fase, "Obra activa");
  });

  it("mis_propiedades solo trae las del propietario", async () => {
    const seen: CreateParams[] = [];
    setAiCreateForTests(async (params) => {
      seen.push(params);
      return seen.length === 1 ? toolUse("t1", "mis_propiedades", {}) : text("Listo.");
    });
    await h.call(P.owner, "POST", "/api/asistente/mensajes", {
      messages: [{ role: "user", text: "¿Qué propiedades tengo?" }],
    });
    const list = JSON.parse(lastToolResult(seen[1]!).content) as { property_code: string }[];
    const [own] = await adminQuery<{ n: number }>(
      h,
      "select count(*)::int as n from public.properties where owner_user_id = $1",
      [P.owner],
    );
    assert.equal(list.length, own!.n);
    assert.ok(list.every((p) => p.property_code.startsWith("DEMO-")));
  });

  it("un borrador inválido vuelve al modelo como error, sin guardarse", async () => {
    const seen: CreateParams[] = [];
    setAiCreateForTests(async (params) => {
      seen.push(params);
      return seen.length === 1
        ? toolUse("t1", "preparar_borrador", {
            codigo_propiedad: "DEMO-LOTE-006",
            tipo: "piscina_gigante",
            titulo: "Piscina",
            notas: "x",
          })
        : text("No pude guardar el borrador.");
    });
    const res = await h.call(P.owner, "POST", "/api/asistente/mensajes", {
      messages: [{ role: "user", text: "Prepárame una piscina" }],
    });
    assert.equal(res.statusCode, 200);
    assert.equal(lastToolResult(seen[1]!).is_error, true);
    assert.equal((res.body as { drafts: unknown[] }).drafts.length, 0);
  });

  it("una herramienta desconocida se contesta como error y el chat sigue", async () => {
    const seen: CreateParams[] = [];
    setAiCreateForTests(async (params) => {
      seen.push(params);
      return seen.length === 1 ? toolUse("t1", "someter_tramite", {}) : text("No puedo hacer eso.");
    });
    const res = await h.call(P.owner, "POST", "/api/asistente/mensajes", {
      messages: [{ role: "user", text: "Somete mi trámite" }],
    });
    assert.equal(res.statusCode, 200);
    assert.match(lastToolResult(seen[1]!).content, /no disponible para su rol/);
  });

  it("buscar_normativa no envía correos ni teléfonos del personal al modelo", async () => {
    const seen: CreateParams[] = [];
    setAiCreateForTests(async (params) => {
      seen.push(params);
      return seen.length === 1
        ? toolUse("t1", "buscar_normativa", { consulta: "inspecciones de mensura anticipación" })
        : text("Debe pedirla con 10 días hábiles.");
    });
    await h.call(P.owner, "POST", "/api/asistente/mensajes", {
      messages: [{ role: "user", text: "¿Cómo pido Mensura?" }],
    });
    const result = lastToolResult(seen[1]!).content;
    assert.match(result, /mensura/i);
    assert.doesNotMatch(result, /@costasur/);
  });

  it("buscar_normativa entiende una pregunta en lenguaje natural", async () => {
    const seen: CreateParams[] = [];
    setAiCreateForTests(async (params) => {
      seen.push(params);
      return seen.length === 1
        ? toolUse("t1", "buscar_normativa", {
            consulta: "¿Qué retiros pide la normativa para mi solar?",
          })
        : text("Los retiros dependen del sector.");
    });
    await h.call(P.owner, "POST", "/api/asistente/mensajes", {
      messages: [{ role: "user", text: "¿Qué retiros pide la normativa para mi solar?" }],
    });
    const found = JSON.parse(lastToolResult(seen[1]!).content) as { titulo: string }[];
    assert.ok(Array.isArray(found) && found.length > 0, "encuentra fragmentos");
    assert.ok(
      found.some((f) => /retiro|lindero/i.test(f.titulo)),
      "y el primero trata de retiros",
    );
  });

  it("mis_propiedades da la fase en lenguaje llano", async () => {
    const seen: CreateParams[] = [];
    setAiCreateForTests(async (params) => {
      seen.push(params);
      return seen.length === 1 ? toolUse("t1", "mis_propiedades", {}) : text("Listo.");
    });
    await h.call(P.owner, "POST", "/api/asistente/mensajes", {
      messages: [{ role: "user", text: "¿Qué tengo?" }],
    });
    const content = lastToolResult(seen[1]!).content;
    assert.match(content, /Obra activa/);
    assert.doesNotMatch(content, /obra_activa|planos_tecnicos/);
  });

  it("un modelo que no deja de pedir herramientas se corta a los 6 pasos", async () => {
    let calls = 0;
    setAiCreateForTests(async () => {
      calls++;
      return toolUse(`t${calls}`, "mis_propiedades", {});
    });
    const res = await h.call(P.owner, "POST", "/api/asistente/mensajes", {
      messages: [{ role: "user", text: "Hola" }],
    });
    assert.equal(res.statusCode, 200);
    assert.equal(calls, 6);
    assert.match((res.body as { reply: string }).reply, /más pasos/);
  });

  it("devuelve al modelo su propia respuesta sin tocarla (bloques de razonamiento incluidos)", async () => {
    const seen: CreateParams[] = [];
    const first = msg(
      [
        { type: "thinking", thinking: "", signature: "firma" },
        { type: "tool_use", id: "t1", name: "mis_propiedades", input: {} },
      ],
      "tool_use",
    );
    setAiCreateForTests(async (params) => {
      seen.push(structuredClone(params));
      return seen.length === 1 ? first : text("Listo.");
    });
    await h.call(P.owner, "POST", "/api/asistente/mensajes", {
      messages: [{ role: "user", text: "Hola" }],
    });
    assert.deepEqual(seen[1]!.messages[1]!.content, first.content);
  });

  it("historial: como mucho 20 mensajes de 4000 caracteres", async () => {
    setAiCreateForTests(async () => text("ok"));
    const many = Array.from({ length: 21 }, (_, i) => ({
      role: i % 2 ? "assistant" : "user",
      text: "x",
    }));
    assert.equal(
      (await h.call(P.owner, "POST", "/api/asistente/mensajes", { messages: many })).statusCode,
      400,
    );
    assert.equal(
      (
        await h.call(P.owner, "POST", "/api/asistente/mensajes", {
          messages: [{ role: "user", text: "x".repeat(4001) }],
        })
      ).statusCode,
      400,
    );
  });

  it("como mucho 20 borradores abiertos", async () => {
    const lot = await propertyIdOf(h, "DEMO-LOTE-006");
    await h.db.query("select set_config('app.user_id', $1, true)", [P.owner]);
    for (let i = 0; i < 20; i++) {
      await h.db.query("select app.save_owner_draft($1, 'paisajismo', $2, null)", [
        lot,
        `Borrador ${i}`,
      ]);
    }
    await h.db.query("savepoint lleno");
    await assert.rejects(
      h.db.query("select app.save_owner_draft($1, 'paisajismo', 'Borrador 21', null)", [lot]),
      /demasiados borradores/,
    );
    await h.db.query("rollback to savepoint lleno");
    // Limpieza: los descarta para no afectar a las pruebas siguientes.
    await h.db.query(
      `select app.discard_owner_draft(id) from public.ai_owner_drafts
        where owner_id = app.current_user_id() and status = 'borrador'`,
    );
  });
});

describe("modo simulado de desarrollo (CDE_AI_SIMULADO)", () => {
  it("recorre el camino real sin IA: revisión con cita verificada, chat con borrador, costo 0", async () => {
    const key = config.ANTHROPIC_API_KEY;
    config.ANTHROPIC_API_KEY = undefined; // el simulado solo actúa sin clave
    config.CDE_AI_SIMULADO = true;
    try {
      const status = await h.call(P.owner, "GET", "/api/ia/estado");
      assert.equal(status.body.enabled, true);
      assert.equal(status.body.simulated, true);
      assert.equal((status.body.profile as { key: string }).key, "propietario");

      const res = await h.call(P.review, "POST", `/api/projects/${withForm}/ia/revision-takeoff`);
      assert.equal(res.statusCode, 201, JSON.stringify(res.body));
      const review = res.body as unknown as AiTakeoffReview;
      assert.equal(review.model, "simulado");
      assert.ok(review.items.some((i) => i.rule === "ocupacion" && i.severity === "aviso"));
      assert.ok(review.items.every((i) => i.citations.length <= 1));
      assert.match(review.summary, /simulada/);

      const chat = await h.call(P.owner, "POST", "/api/asistente/mensajes", {
        messages: [{ role: "user", text: "Prepárame un borrador para arreglar el jardín" }],
      });
      assert.equal(chat.statusCode, 200, JSON.stringify(chat.body));
      const reply = chat.body as { reply: string; drafts: { project_type: string }[] };
      assert.equal(reply.drafts[0]?.project_type, "paisajismo");
      assert.match(reply.reply, /simulada/);

      const [cost] = await adminQuery<{ total: string }>(
        h,
        "select coalesce(sum(cost_usd), 0)::text as total from public.ai_usage where model = 'simulado'",
      );
      assert.equal(Number(cost!.total), 0);
    } finally {
      config.CDE_AI_SIMULADO = false;
      config.ANTHROPIC_API_KEY = key;
    }
  });
});

describe("topes y costo", () => {
  it("el chat entrega texto llano aunque el modelo escriba Markdown", () => {
    assert.equal(
      plainText(
        "**Qué pide la norma**\n*Manual 2026, p. 5:*\n- La instalación se **registra** antes.",
      ),
      "Qué pide la norma\nManual 2026, p. 5:\n- La instalación se registra antes.",
    );
    assert.equal(plainText("## Resumen\nTodo bien"), "Resumen\nTodo bien");
    assert.equal(plainText("Precio 2 * 3 = 6"), "Precio 2 * 3 = 6", "no toca un asterisco suelto");
  });

  it("redacta correos y teléfonos antes de enviar texto al modelo", () => {
    assert.equal(
      redactContacts("Escriba a persona@example.com o llame al 809-555-1234."),
      "Escriba a [correo] o llame al [teléfono].",
    );
  });

  it("costo estimado con los precios de claude-opus-5-5", () => {
    const million = {
      input_tokens: 1_000_000,
      output_tokens: 1_000_000,
      cache_read_input_tokens: 1_000_000,
      cache_creation_input_tokens: 1_000_000,
    } as never;
    assert.equal(Number(estimateCostUsd(million, "claude-opus-5-5").toFixed(2)), 29.2);
    assert.equal(Number(estimateCostUsd(million, "claude-sonnet-5-5").toFixed(2)), 14.6);
    // Respaldo sin precio conocido: se estima con el precio del modelo pedido.
    assert.equal(
      Number(estimateCostUsd(million, "claude-opus-4-8", "claude-sonnet-5-5").toFixed(2)),
      14.6,
    );
  });

  it("el gasto de otra persona también cuenta para el tope del CDE", async () => {
    setAiCreateForTests(async () => text("ok"));
    await h.call(P.owner, "POST", "/api/asistente/mensajes", {
      messages: [{ role: "user", text: "Hola" }],
    });
    const previous = config.CDE_AI_DAILY_USD;
    config.CDE_AI_DAILY_USD = 0.01; // la llamada anterior ya costó más (2000 + 500 tokens)
    try {
      const res = await h.call(P.review, "POST", `/api/projects/${withForm}/ia/revision-takeoff`);
      assert.equal(res.statusCode, 429);
    } finally {
      config.CDE_AI_DAILY_USD = previous;
    }
  });

  it("límite de llamadas por persona y día", async () => {
    setAiCreateForTests(async () => text("ok"));
    const previous = config.CDE_AI_USER_DAILY_CALLS;
    config.CDE_AI_USER_DAILY_CALLS = 1;
    try {
      const res = await h.call(P.owner, "POST", "/api/asistente/mensajes", {
        messages: [{ role: "user", text: "Hola otra vez" }],
      });
      assert.equal(res.statusCode, 429);
      assert.match(String(res.body.error), /límite diario/);
    } finally {
      config.CDE_AI_USER_DAILY_CALLS = previous;
    }
  });

  it("la revisión de otro expediente no se ve desde DEMO-001 (cada una con su expediente)", async () => {
    const res = await h.call(P.review, "GET", `/api/projects/${DEMO_PROJECT}/ia/revision-takeoff`);
    assert.equal(res.statusCode, 200);
    assert.equal((res.body as { latest: unknown }).latest, null);
  });
});
