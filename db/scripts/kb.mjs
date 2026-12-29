// Carga la base de conocimiento normativa (esquema kb, ADR 0008) desde
// fixtures/costasur/datos/*.json. Idempotente: vacía y recarga en una transacción.
// Se ejecuta en cada seed y también suelta: npm run db:kb
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dbDir, withClient } from "./lib.mjs";

const DATA = join(dbDir, "..", "fixtures", "costasur", "datos");
const read = (name) => JSON.parse(readFileSync(join(DATA, name), "utf8"));

/** Inserta filas en bloque con parámetros ($1, $2…) y devuelve cuántas. */
async function insertRows(client, table, columns, rows, onConflict = "") {
  if (rows.length === 0) return 0;
  const values = [];
  const tuples = rows.map((row) => {
    const marks = row.map((value) => {
      values.push(value);
      return `$${values.length}`;
    });
    return `(${marks.join(", ")})`;
  });
  await client.query(
    `insert into kb.${table} (${columns.join(", ")}) values ${tuples.join(", ")} ${onConflict}`,
    values,
  );
  return rows.length;
}

export async function loadKb(client) {
  const docs = read("documentos.json");
  const sectors = read("sectores.json");
  const density = read("densidad.json");
  const infractions = read("infracciones.json");
  const requirements = read("requisitos.json");
  const decisions = read("decisiones_normativas.json");
  const calendar = read("calendario.json");
  const fragments = read("fragmentos.json");
  const indicators = read("indicadores.json");
  const phase2 = read("fase2.json");
  const registration = read("registro_obra.json");
  const survey = read("mensura.json");
  const panels = read("paneles.json");
  const limits = read("limites.json");

  await client.query("begin");
  try {
    await client.query(`
      truncate kb.norm_fragments, kb.norm_documents, kb.density_rules, kb.multi_lot_rules,
               kb.infractions, kb.requirements, kb.norm_decisions, kb.settings restart identity
    `);
    // Tipologías y sectores se actualizan en sitio: public.properties referencia
    // kb.sector_rules. Un sector que desaparezca del JSON y siga en uso hace fallar la carga.
    const counts = {};
    counts.documentos = await insertRows(
      client,
      "norm_documents",
      ["code", "version", "title", "effective_from", "supersedes", "prevails", "file_path"],
      docs.map((d) => [
        d.codigo,
        d.version,
        d.titulo,
        d.vigente_desde,
        d.sustituye,
        d.prevalece,
        d.archivo,
      ]),
    );
    counts.fragmentos = 0;
    for (let i = 0; i < fragments.length; i += 200) {
      counts.fragmentos += await insertRows(
        client,
        "norm_fragments",
        ["id", "document_code", "section", "title", "page", "body"],
        fragments
          .slice(i, i + 200)
          .map((f) => [f.id, f.documento, f.seccion, f.titulo, f.pagina, f.texto]),
      );
    }
    counts.tipologias = await insertRows(
      client,
      "typologies",
      ["code", "description"],
      Object.entries(sectors.tipologias),
      "on conflict (code) do update set description = excluded.description",
    );
    counts.sectores = await insertRows(
      client,
      "sector_rules",
      [
        "id",
        "name",
        "typology",
        "setback_front_m",
        "setback_rear_m",
        "setback_side_m",
        "max_height_m",
        "max_levels",
        "max_npt_m",
        "flat_roof_max_pct",
        "is_villa_point",
        "source",
      ],
      sectors.items.map((s) => [
        s.id,
        s.nombre,
        s.tipologia,
        s.retiro_frontal_m,
        s.retiro_posterior_m,
        s.retiro_lateral_m,
        s.altura_max_m,
        s.niveles_max,
        s.npt_max_m,
        s.techo_plano_max_pct,
        s.es_punto_de_villa,
        s.fuente,
      ]),
      `on conflict (id) do update set ${[
        "name",
        "typology",
        "setback_front_m",
        "setback_rear_m",
        "setback_side_m",
        "max_height_m",
        "max_levels",
        "max_npt_m",
        "flat_roof_max_pct",
        "is_villa_point",
        "source",
      ]
        .map((c) => `${c} = excluded.${c}`)
        .join(", ")}`,
    );
    const ids = sectors.items.map((s) => s.id);
    await client.query("delete from kb.sector_rules where not (id = any($1::text[]))", [ids]);
    const codes = Object.keys(sectors.tipologias);
    await client.query("delete from kb.typologies where not (code = any($1::text[]))", [codes]);
    counts.densidad = await insertRows(
      client,
      "density_rules",
      ["key", "value"],
      Object.entries(density.limites),
    );
    counts.solares_multiples = await insertRows(
      client,
      "multi_lot_rules",
      ["lots", "occupancy_max_pct", "construction_max_pct", "side_setback_factor"],
      density.solares_multiples.map((m) => [
        m.solares,
        m.ocupacion_max_pct,
        m.construccion_max_pct,
        m.factor_retiro_lateral,
      ]),
    );
    counts.infracciones = await insertRows(
      client,
      "infractions",
      [
        "code",
        "section",
        "description",
        "reference_amount_usd",
        "unit",
        "detail",
        "severity",
        "cde_control",
        "detecting_role",
        "cde_note",
      ],
      infractions.items.map((x) => [
        x.codigo,
        x.seccion,
        x.infraccion,
        x.monto_referencia_usd,
        x.unidad,
        x.detalle,
        x.gravedad,
        x.control_cde,
        x.rol_detecta,
        x.nota_cde ?? null,
      ]),
    );
    counts.requisitos = await insertRows(
      client,
      "requirements",
      ["phase", "requirement", "source", "cde_category", "cde_status"],
      requirements.map((r) => [r.fase, r.requisito, r.fuente, r.categoria_cde, r.estado_cde]),
    );
    counts.decisiones = await insertRows(
      client,
      "norm_decisions",
      ["code", "topic", "convenios_2013", "manual_2026", "cde_rule", "status", "decided_by"],
      decisions.map((d) => [
        d.id,
        d.tema,
        d.convenios_2013,
        d.manual_2026_o_formulario,
        d.regla_cde,
        d.estado,
        d.decidido_por,
      ]),
    );
    counts.ajustes = await insertRows(
      client,
      "settings",
      ["key", "value"],
      [
        ["calendario", JSON.stringify(calendar)],
        ["infracciones", JSON.stringify(infractions.reglas)],
        ["takeoff", JSON.stringify({ criterio: density.criterio_takeoff })],
        ["plazos", JSON.stringify(calendar.plazos_dias_habiles ?? {})],
        ["indicadores", JSON.stringify(indicators)],
        ["fase2", JSON.stringify(phase2)],
        ["registro_obra", JSON.stringify(registration)],
        ["mensura", JSON.stringify(survey)],
        ["paneles", JSON.stringify(panels)],
        ["limites", JSON.stringify(limits)],
      ],
    );
    await client.query("commit");
    return counts;
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

if (process.argv[1]?.endsWith("kb.mjs")) {
  const counts = await withClient(loadKb);
  console.log("Base de conocimiento cargada:", counts);
}
