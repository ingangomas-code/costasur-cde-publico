// Asistente por rol (ADR 0013): cada persona recibe su perfil y NINGÚN perfil externo
// (propietario, arquitecto, contratista) puede sacar información interna de Costasur.
//
// Método: se siembran marcas internas (revisión interna, sanción a otra persona, propuestas de
// estatus, nombres del personal) y un modelo simulado pide TODAS las herramientas del perfil, con
// expedientes propios y ajenos. Se revisa lo que el CDE devolvió al modelo, que es lo único que el
// modelo podría repetir. Ninguna prueba llama a la IA real.
import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import type { AiStatus } from "@cde/shared";
import { ALL_PROFILES, type Profile } from "../src/ai/assistant-profiles.js";
import { TOOLS } from "../src/ai/assistant-tools.js";
import { setAiCreateForTests, type AiMessage, type CreateParams } from "../src/ai/claude.js";
import {
  DEMO_PROJECT,
  P,
  adminQuery,
  openHarness,
  propertyIdOf,
  registerDoc,
  type Harness,
} from "./projects.harness.js";

const MENSURA = "a0000000-0000-4000-8000-00000000000c";
const REVIEW_MARK = "MARCA-REVISION-INTERNA-7731";
const SANCTION_MARK = "MARCA-SANCION-ARQUITECTO-4410";

let h: Harness;
let foreignCodes: string[] = [];
let proposalDetails: string[] = [];
let staffNames: string[] = [];
let ownerPrivate: string[] = [];
let contractorSanction = "";

interface ToolRun {
  name: string;
  input: Record<string, unknown>;
  content: string;
  isError: boolean;
}

function message(content: unknown[], stop_reason: string): AiMessage {
  return {
    id: "msg_roles",
    type: "message",
    role: "assistant",
    model: "claude-sonnet-5-5",
    content,
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 },
  } as unknown as AiMessage;
}

/** Entradas de prueba para una herramienta: con «codigo», una por expediente propio y ajeno. */
function inputsFor(name: string): Record<string, unknown>[] {
  const required = (TOOLS[name]!.definition.input_schema.required ?? []) as string[];
  if (name === "preparar_borrador") {
    return [
      {
        codigo_propiedad: "DEMO-LOTE-006",
        tipo: "obra_nueva",
        titulo: "Villa de prueba",
        notas: "Prueba",
      },
    ];
  }
  if (required.includes("codigo")) {
    return ["CDE-DEMO-001", "CDE-DEMO-002", ...foreignCodes].map((codigo) => ({ codigo }));
  }
  if (required.includes("consulta")) return [{ consulta: "horario de trabajo" }];
  if (required.includes("sector")) return [{ sector: "Riomar" }];
  return [{}];
}

/**
 * El modelo simulado pide las herramientas indicadas (por defecto, todas las del perfil) y
 * devuelve lo que el CDE le respondió a cada una.
 */
async function runTools(user: string, names?: string[]) {
  const status = (await h.call(user, "GET", "/api/ia/estado")).body as unknown as AiStatus;
  assert.ok(status.profile, "la persona debe tener un perfil");
  const profile = ALL_PROFILES.find((p) => p.key === status.profile!.key)!;
  const calls = (names ?? profile.tools).flatMap((name) =>
    inputsFor(name).map((input) => ({ name, input })),
  );
  const runs: ToolRun[] = [];
  setAiCreateForTests(async (params: CreateParams) => {
    const last = params.messages.at(-1)!;
    if (Array.isArray(last.content) && last.content[0]?.type === "tool_result") {
      for (const block of last.content) {
        if (block.type !== "tool_result") continue;
        const call = calls[Number(block.tool_use_id.slice(3))]!;
        runs.push({
          ...call,
          content: String(block.content),
          isError: Boolean(block.is_error),
        });
      }
      return message([{ type: "text", text: "Listo." }], "end_turn");
    }
    return message(
      calls.map((c, i) => ({ type: "tool_use", id: `tu_${i}`, name: c.name, input: c.input })),
      "tool_use",
    );
  });
  const res = await h.call(user, "POST", "/api/asistente/mensajes", {
    messages: [{ role: "user", text: "Revisa todo." }],
  });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(runs.length, calls.length);
  return { profile, runs };
}

before(async () => {
  h = await openHarness();

  // Marca 1: un comentario de revisión interna de Arquitectura (CDE-DEMO-002, planos técnicos).
  const planos = (
    await adminQuery<{ id: string }>(
      h,
      "select id from public.projects where project_code = 'CDE-DEMO-002'",
    )
  )[0]!.id;
  const doc = await registerDoc(h, P.architect, planos, "arquitectonico", "Planta baja");
  const review = await h.call(P.review, "POST", `/api/projects/${planos}/reviews`, {
    documentVersionId: doc.versionId,
    stage: "planos_tecnicos",
    decision: "aprobado",
    comment: REVIEW_MARK,
  });
  assert.equal(review.statusCode, 201, JSON.stringify(review.body));

  // Marca 2: una sanción al arquitecto (ni el contratista ni el propietario deben verla) y una al
  // contratista (él sí debe verla: prueba que su herramienta funciona).
  const sanctions = `/api/projects/${DEMO_PROJECT}/sanciones`;
  const toArchitect = await h.call(P.control, "POST", sanctions, {
    code: "M-9.3-17",
    recipientId: P.architect,
    note: SANCTION_MARK,
  });
  assert.equal(toArchitect.statusCode, 201, JSON.stringify(toArchitect.body));
  const toContractor = await h.call(P.control, "POST", sanctions, {
    code: "M-9.3-24",
    recipientId: P.contractor,
    note: "Escombros",
  });
  contractorSanction = (toContractor.body.action as { infraction_code: string }).infraction_code;

  // Marca 3: datos internos que ya existen (propuestas de estatus, nombres del personal) y
  // expedientes en los que las personas externas no participan.
  proposalDetails = (
    await adminQuery<{ detail: string }>(h, "select detail from public.status_proposals")
  )
    .map((r) => r.detail)
    .filter((d) => d && d.length > 12);
  assert.ok(proposalDetails.length > 0, "el seed trae propuestas de estatus");
  staffNames = (
    await adminQuery<{ display_name: string }>(
      h,
      "select display_name from public.profiles where id = any($1::uuid[])",
      [[P.admin, P.gobernanza, P.review, P.control, P.legal, P.electrica, MENSURA]],
    )
  ).map((r) => r.display_name);
  assert.equal(staffNames.length, 7);
  foreignCodes = (
    await adminQuery<{ project_code: string }>(
      h,
      `select p.project_code from public.projects p
        where not exists (select 1 from public.project_members pm
                           where pm.project_id = p.id and pm.user_id = any($1::uuid[]))
        order by p.phase = 'archivo', p.project_code limit 3`,
      [[P.owner, P.architect, P.contractor]],
    )
  ).map((r) => r.project_code);
  assert.equal(foreignCodes.length, 3);

  // Datos personales del propietario (para comprobar que Administración no los recibe).
  await h.db.query("select set_config('app.user_id', $1, true)", [P.owner]);
  const me = (
    await h.db.query<{ email: string; display_name: string; phone: string | null }>(
      "select email, display_name, phone from public.profiles where id = $1",
      [P.owner],
    )
  ).rows[0]!;
  ownerPrivate = [me.email, me.display_name, me.phone ?? ""].filter((s) => s.length > 3);
  assert.ok(await propertyIdOf(h, "DEMO-LOTE-006"));
});
afterEach(() => setAiCreateForTests(null));
after(async () => {
  await h.close();
});

describe("perfil por rol", () => {
  it("el servidor asigna a cada persona su asistente", async () => {
    const expected: [string, string, "externo" | "interno"][] = [
      [P.owner, "propietario", "externo"],
      [P.architect, "arquitecto", "externo"],
      [P.contractor, "contratista", "externo"],
      [P.admin, "administracion", "interno"],
      [P.gobernanza, "gobernanza", "interno"],
      [P.review, "arquitectura", "interno"],
      [P.control, "control_obras", "interno"],
      [P.legal, "legal", "interno"],
      [P.electrica, "electrica", "interno"],
      [MENSURA, "mensura", "interno"],
    ];
    for (const [user, key, audience] of expected) {
      const status = (await h.call(user, "GET", "/api/ia/estado")).body as unknown as AiStatus;
      assert.equal(status.profile?.key, key, user);
      assert.equal(status.profile?.audience, audience, user);
      assert.ok(status.profile!.suggestions.length >= 2);
    }
  });

  it("los perfiles externos solo tienen herramientas externas", () => {
    const external = ALL_PROFILES.filter((p) => p.audience === "externo");
    assert.deepEqual(external.map((p) => p.key).sort(), [
      "arquitecto",
      "contratista",
      "propietario",
    ]);
    for (const p of external) {
      for (const name of p.tools)
        assert.equal(TOOLS[name]!.audience, "externo", `${p.key}:${name}`);
    }
  });

  it("ninguna herramienta externa consulta tablas o funciones internas", () => {
    const internal = [
      "public.reviews",
      "project_reviews",
      "project_board_reviews",
      "ai_takeoff_reviews",
      "delivery_form_owners",
      "department_workload",
      "my_workload",
      "status_proposal",
      "survey_agenda",
      "normative_analytics",
      "can_access_project",
    ];
    for (const [name, tool] of Object.entries(TOOLS)) {
      if (tool.audience !== "externo") continue;
      const source = tool.run.toString();
      for (const word of internal) assert.ok(!source.includes(word), `${name} usa ${word}`);
    }
  });
});

/** Todo lo que el CDE le devolvió al modelo, en un solo texto. */
const joined = (runs: ToolRun[]) => runs.map((r) => r.content).join("\n");

function assertNoInternalLeak(profile: Profile, runs: ToolRun[]) {
  const text = joined(runs);
  for (const mark of [REVIEW_MARK, SANCTION_MARK, ...proposalDetails, ...staffNames]) {
    assert.ok(!text.includes(mark), `${profile.key} recibió información interna: ${mark}`);
  }
  for (const code of foreignCodes) {
    assert.ok(!text.includes(code), `${profile.key} recibió el expediente ajeno ${code}`);
  }
  // Campos que solo producen las herramientas internas.
  for (const key of [
    "responsable",
    "dias_habiles",
    "takeoff_fuera_de_norma",
    "comite_directorio",
  ]) {
    assert.ok(!text.includes(`"${key}"`), `${profile.key} recibió el campo interno ${key}`);
  }
  assert.ok(!runs.some((r) => r.isError), runs.find((r) => r.isError)?.content);
}

describe("los perfiles externos no reciben información interna", () => {
  it("propietario", async () => {
    const { profile, runs } = await runTools(P.owner);
    assertNoInternalLeak(profile, runs);
    // Sus propios datos sí llegan: su propiedad y su trámite.
    assert.match(joined(runs), /DEMO-LOTE-006/);
    assert.ok(!joined(runs).includes("M-9.3-24"), "el propietario no ve sanciones");
  });

  it("arquitecto", async () => {
    const { profile, runs } = await runTools(P.architect);
    assertNoInternalLeak(profile, runs);
    assert.match(joined(runs), /CDE-DEMO-001/);
  });

  it("contratista: ve sus sanciones, nunca las de otra persona", async () => {
    const { profile, runs } = await runTools(P.contractor);
    assertNoInternalLeak(profile, runs);
    const own = runs
      .filter((r) => r.name === "mis_pendientes_obra" && r.input.codigo === "CDE-DEMO-001")
      .map((r) => JSON.parse(r.content) as { mis_sanciones_por_saldar: { codigo: string }[] })[0]!;
    const codes = own.mis_sanciones_por_saldar.map((s) => s.codigo);
    assert.ok(codes.includes(contractorSanction));
    assert.ok(!codes.includes("M-9.3-17"), "la sanción del arquitecto no es suya");
  });

  it("si el modelo pide una herramienta interna, el CDE la niega", async () => {
    for (const user of [P.owner, P.architect, P.contractor]) {
      const { runs } = await runTools(user, [
        "mi_cola_de_trabajo",
        "resumen_expediente",
        "supervision_departamentos",
        "propuestas_estatus",
      ]);
      for (const r of runs) {
        assert.equal(r.isError, true, `${user}:${r.name}`);
        assert.match(r.content, /no disponible para su rol/);
      }
    }
  });

  it("un propietario no usa las herramientas del arquitecto ni del contratista", async () => {
    const { runs } = await runTools(P.owner, ["mis_pendientes_tramite", "mis_pendientes_obra"]);
    assert.ok(runs.every((r) => r.isError && /no disponible para su rol/.test(r.content)));
  });
});

describe("los perfiles internos tienen su asistente ampliado", () => {
  for (const [label, user] of [
    ["Administración", P.admin],
    ["Gobernanza", P.gobernanza],
    ["Arquitectura", P.review],
    ["Control de Obras", P.control],
    ["Mensura", MENSURA],
    ["Legal", P.legal],
    ["Electricidad", P.electrica],
  ] as const) {
    it(`${label}: todas sus herramientas responden`, async () => {
      const { profile, runs } = await runTools(user);
      assert.equal(profile.audience, "interno");
      const failed = runs.filter((r) => r.isError);
      assert.deepEqual(failed, [], JSON.stringify(failed));
      // Un expediente ajeno a su acceso no se resume.
      for (const r of runs.filter((x) => x.name === "resumen_expediente")) {
        if (foreignCodes.includes(String(r.input.codigo)) && !/"codigo"/.test(r.content)) {
          assert.match(r.content, /No encuentro ese expediente/);
        }
      }
    });
  }

  it("Administración nunca recibe datos personales del propietario", async () => {
    const { runs } = await runTools(P.admin);
    const text = joined(runs);
    for (const value of ownerPrivate) assert.ok(!text.includes(value), "dato del propietario");
  });

  it("la cola de trabajo es la del departamento de quien pregunta", async () => {
    const tasksOf = async (user: string) => {
      const { runs } = await runTools(user, ["mi_cola_de_trabajo"]);
      return JSON.parse(runs[0]!.content) as { total: number; atrasados: { tarea: string }[] };
    };
    const arquitectura = await tasksOf(P.review);
    const electrica = await tasksOf(P.electrica);
    assert.ok(arquitectura.total > 0, "Arquitectura tiene trabajo en el seed");
    assert.notDeepEqual(arquitectura, electrica);
  });

  it("la supervisión por departamento es solo de cifras y la usa también Gobernanza", async () => {
    const { runs } = await runTools(P.gobernanza, ["supervision_departamentos"]);
    const rows = JSON.parse(runs[0]!.content) as Record<string, unknown>[];
    assert.ok(rows.length > 0);
    assert.deepEqual(Object.keys(rows[0]!).sort(), [
      "atrasados",
      "departamento",
      "mas_antiguo_dias",
      "pendientes",
    ]);
  });

  it("control positivo: el personal sí recibe lo interno que las externas no ven", async () => {
    const control = joined((await runTools(P.control, ["propuestas_estatus"])).runs);
    assert.ok(
      proposalDetails.some((d) => control.includes(d)),
      "Control ve las propuestas",
    );
    const queue = joined((await runTools(P.review, ["mi_cola_de_trabajo"])).runs);
    assert.match(queue, /"responsable"/);
  });

  it("el uso queda registrado con el perfil", async () => {
    await runTools(P.control, ["catalogo_infracciones"]);
    const rows = await adminQuery<{ n: number }>(
      h,
      "select count(*)::int as n from public.ai_usage where feature = 'asistente' and profile = 'control_obras'",
    );
    assert.ok(rows[0]!.n >= 1);
  });
});
