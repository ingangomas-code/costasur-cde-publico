// Genera el BPMN 2.0 del trámite de obra (carriles por perfil) a partir de una tabla de nodos y
// flujos, con la disposición (BPMN DI) calculada por columnas y carriles. Escribe el .bpmn y lo
// incrusta en docs/guia/bpmn-tramite.html para que la página abra también sin servidor.
// Uso (desde COSTASUR-CDE): node docs/guia/bpmn/generar-bpmn.mjs
//
// Fuente de las reglas: las migraciones del flujo (0056-0091) y docs/GUIA_PASEO_COMPLETO.md.
// Cada compuerta de decisión es un control que vive en la base de datos.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

// ------------------------------------------------------------------ Colores (los de la guía)
const TONO = {
  externo: { stroke: "#0f172a", fill: "#f8fafc", lane: "#fbfcfd" },
  arquitectura: { stroke: "#008729", fill: "#e8f5ec", lane: "#f6fbf7" },
  disciplina: { stroke: "#0189d3", fill: "#e6f4fb", lane: "#f5fafd" },
  directorio: { stroke: "#334155", fill: "#f1f5f9", lane: "#f9fafb" },
  inspeccion: { stroke: "#b45309", fill: "#fdf3e7", lane: "#fefaf4" },
  sistema: { stroke: "#64748b", fill: "#f1f5f9", lane: "#f8f9fb" },
};
const FLUJO = "#475569";
const RETRABAJO = "#c2410c";

// ------------------------------------------------------------------ Carriles (de arriba abajo)
const LANES = [
  { id: "prop", name: "Propietario", rows: 1, tono: "externo" },
  { id: "arq", name: "Arquitecto (profesional)", rows: 2, tono: "externo" },
  { id: "con", name: "Contratista", rows: 2, tono: "externo" },
  { id: "ayd", name: "Arquitectura y Diseño", rows: 2, tono: "arquitectura" },
  { id: "ele", name: "Eléctrica", rows: 1, tono: "disciplina" },
  { id: "hid", name: "Hidrosanitaria", rows: 1, tono: "disciplina" },
  { id: "pai", name: "Paisajismo", rows: 1, tono: "disciplina" },
  { id: "adm", name: "Administración General · Directorio", rows: 1, tono: "directorio" },
  { id: "leg", name: "Legal", rows: 1, tono: "directorio" },
  { id: "ctl", name: "Control de Obras", rows: 2, tono: "inspeccion" },
  { id: "men", name: "Mensura", rows: 1, tono: "inspeccion" },
  { id: "sis", name: "Sistema CDE", rows: 1, tono: "sistema" },
];

// ------------------------------------------------------------------ Nodos
// t: start · end · user · service · xor · and · or · esp (subproceso de evento, plegado)
// c: columna (admite medias) · r: fila dentro del carril
const N = [
  // Apertura: abrir el expediente ya es la autorización (0085)
  { id: "S_start", t: "start", lane: "prop", c: 0, name: "Quiere hacer una obra en su propiedad" },
  {
    id: "T_abrir",
    t: "user",
    lane: "prop",
    c: 1,
    name: "Abrir el expediente e indicar a su profesional",
  },
  {
    id: "T_carta",
    t: "service",
    lane: "sis",
    c: 2,
    name: "Generar código, carta de autorización y aviso",
  },
  { id: "T_aceptar", t: "user", lane: "arq", c: 3, name: "Aceptar el encargo" },
  { id: "G_acepta", t: "xor", lane: "arq", c: 4, name: "¿Acepta?" },
  { id: "E_rech", t: "end", lane: "prop", c: 5, name: "Encargo rechazado" },
  // Entrada alterna: el propietario no usa el CDE (0085 §3)
  { id: "S_alt", t: "start", lane: "arq", c: 0, r: 1, name: "El propietario no usa el CDE" },
  {
    id: "T_pedir",
    t: "user",
    lane: "arq",
    c: 1,
    r: 1,
    name: "Pedir la apertura y subir la carta firmada",
  },
  { id: "G_alt1", t: "and", lane: "arq", c: 2, r: 1 },
  { id: "T_legal", t: "user", lane: "leg", c: 3, name: "Confirmar la propiedad y su titular" },
  { id: "T_ctlsol", t: "user", lane: "ctl", c: 3, name: "Revisar la solicitud de apertura" },
  { id: "G_alt2", t: "and", lane: "leg", c: 4 },
  { id: "T_valcarta", t: "user", lane: "ayd", c: 5, name: "Validar la carta firmada" },
  { id: "G_merge", t: "xor", lane: "arq", c: 6 },
  { id: "G_via", t: "xor", lane: "arq", c: 7, name: "¿Qué vía?" },
  // Vía mayor: anteproyecto, Comité y Directorio (0058, 0060)
  { id: "G_m1", t: "xor", lane: "arq", c: 8 },
  {
    id: "T_ante",
    t: "user",
    lane: "arq",
    c: 9,
    name: "Llenar el Formulario de Entrega y cargar el anteproyecto",
  },
  {
    id: "T_revante",
    t: "user",
    lane: "ayd",
    c: 10,
    name: "Revisar el anteproyecto: comentar y dictaminar",
  },
  { id: "G_rev1", t: "xor", lane: "ayd", c: 11, name: "¿Aprobado?" },
  {
    id: "T_corr1",
    t: "user",
    lane: "arq",
    c: 11,
    name: "Responder comentarios y subir la versión nueva",
  },
  { id: "T_comite", t: "user", lane: "ayd", c: 12, name: "Recomendación del Comité de Diseño" },
  { id: "T_dir", t: "user", lane: "adm", c: 13, name: "Decidir en el Directorio de Planificación" },
  { id: "G_dir", t: "xor", lane: "adm", c: 14, name: "¿Aprueba?" },
  {
    id: "T_cartadir",
    t: "service",
    lane: "sis",
    c: 15,
    name: "Publicar la Carta de aprobación del Directorio",
  },
  // Planos técnicos: disciplinas dictaminan, Arquitectura sella (0062, 0083)
  { id: "G_m2", t: "xor", lane: "arq", c: 16 },
  {
    id: "T_tec",
    t: "user",
    lane: "arq",
    c: 17,
    name: "Cargar planos técnicos y declarar el programa de áreas",
  },
  { id: "G_areas", t: "xor", lane: "arq", c: 18, name: "¿El programa cambia más del 10 %?" },
  { id: "G_m4", t: "xor", lane: "ayd", c: 19 },
  { id: "G_or1", t: "or", lane: "ayd", c: 20, name: "Disciplinas que aplican" },
  { id: "T_rarq", t: "user", lane: "ayd", c: 21, name: "Revisar arquitectura y estructurales" },
  { id: "T_ele", t: "user", lane: "ele", c: 21, name: "Dictamen eléctrico" },
  { id: "T_hid", t: "user", lane: "hid", c: 21, name: "Dictamen hidrosanitario" },
  { id: "T_pai", t: "user", lane: "pai", c: 21, name: "Dictamen de paisajismo" },
  { id: "G_or2", t: "or", lane: "ayd", c: 22 },
  { id: "G_fav", t: "xor", lane: "ayd", c: 23, name: "¿Todo favorable?" },
  { id: "T_corr2", t: "user", lane: "arq", c: 23, name: "Corregir y subir la versión nueva" },
  { id: "T_sello", t: "user", lane: "ayd", c: 24, name: "Sellar los planos (único que sella)" },
  {
    id: "T_qr",
    t: "service",
    lane: "sis",
    c: 25,
    name: "Emitir el juego ejecutivo sellado con QR",
  },
  // Inicio de obra: Registro de Obra 01.05 con doble aceptación (0064)
  { id: "T_autcon", t: "user", lane: "prop", c: 26, name: "Autorizar al contratista" },
  { id: "G_m3", t: "xor", lane: "con", c: 27 },
  {
    id: "T_reg",
    t: "user",
    lane: "con",
    c: 28,
    name: "Llenar el Registro de Obra 01.05 y aceptarlo",
  },
  { id: "G_p3", t: "and", lane: "con", c: 29 },
  { id: "T_regprop", t: "user", lane: "prop", c: 30, name: "Aceptar el Registro de Obra" },
  { id: "T_solini", t: "user", lane: "con", c: 30, name: "Solicitar el inicio de obra" },
  { id: "G_p4", t: "and", lane: "con", c: 31 },
  {
    id: "T_noobj",
    t: "user",
    lane: "ctl",
    c: 32,
    name: "No objeción y reunión de inicio en sitio",
  },
  {
    id: "T_lic",
    t: "user",
    lane: "ctl",
    c: 33,
    name: "Emitir la licencia de inicio de obra (12 meses)",
  },
  // Obra activa: bitácora, Mensura e inspección (0065, 0068)
  { id: "G_p5", t: "and", lane: "con", c: 34 },
  { id: "T_bit", t: "user", lane: "con", c: 35, name: "Ejecutar la obra y llevar la bitácora" },
  {
    id: "T_pc",
    t: "user",
    lane: "con",
    c: 35,
    r: 1,
    name: "Solicitar el punto de control (10 días hábiles)",
  },
  { id: "T_men", t: "user", lane: "men", c: 36, name: "Programar y registrar el resultado" },
  { id: "T_insp", t: "user", lane: "ctl", c: 36, name: "Inspeccionar el cumplimiento en obra" },
  { id: "G_pc", t: "xor", lane: "men", c: 37, name: "¿Faltan puntos?" },
  { id: "G_p6", t: "and", lane: "con", c: 38 },
  // Lo que puede pasar en cualquier momento de la obra activa (subprocesos de evento)
  {
    id: "ESP_mod",
    t: "esp",
    lane: "ayd",
    c: 36.5,
    r: 1,
    name: "Modificación del proyecto (sin parar la obra)",
    trigger: "message",
    inner: [
      ["start", "Se pide una modificación"],
      ["user", "Cargar la versión nueva (arquitecto o contratista)"],
      ["user", "Dictamen de las disciplinas y sello de Arquitectura"],
      ["end", "Modificación aprobada"],
    ],
  },
  {
    id: "ESP_pro",
    t: "esp",
    lane: "adm",
    c: 36.5,
    name: "Prórroga de la licencia (decide el Directorio)",
    trigger: "message",
    inner: [
      ["start", "Se pide antes del vencimiento"],
      ["user", "Presentar el cronograma nuevo"],
      ["user", "Decidir la prórroga en el Directorio"],
      ["end", "Prórroga decidida"],
    ],
  },
  {
    id: "ESP_san",
    t: "esp",
    lane: "ctl",
    c: 36.5,
    r: 1,
    name: "Sanción por infracción (catálogo de 38)",
    trigger: "conditional",
    inner: [
      ["start", "Infracción detectada"],
      ["user", "Registrar la infracción del catálogo"],
      ["user", "Registrar el pago (5 días hábiles)"],
      ["end", "Sanción saldada"],
    ],
  },
  {
    id: "ESP_vig",
    t: "esp",
    lane: "sis",
    c: 36.5,
    name: "Aviso de vigencia (60, 30 y 15 días)",
    trigger: "timer",
    inner: [
      ["start", "Revisión diaria"],
      ["service", "Avisar al propietario, al contratista y a Control de Obras"],
      ["end", "Aviso enviado"],
    ],
  },
  // Cierre y Certificado de Terminación (0069, 0077, 0084)
  {
    id: "T_cierre",
    t: "user",
    lane: "con",
    c: 39,
    name: "Solicitar el cierre y subir acta y as built",
  },
  { id: "T_esc", t: "user", lane: "ctl", c: 40, name: "Inspección de retiro de escombros" },
  { id: "G_listo", t: "xor", lane: "ctl", c: 41, name: "¿Listo para cerrar?" },
  {
    id: "T_pend",
    t: "user",
    lane: "con",
    c: 41,
    r: 1,
    name: "Completar los pendientes del cierre",
  },
  {
    id: "T_cert",
    t: "user",
    lane: "ctl",
    c: 42,
    name: "Verificar 11 puntos y emitir el Certificado de Terminación",
  },
  {
    id: "T_arch",
    t: "service",
    lane: "sis",
    c: 43,
    name: "Archivar el expediente y, si era solar, pasarlo a villa",
  },
  { id: "E_end", t: "end", lane: "sis", c: 44, name: "Obra cerrada y archivada" },
];

// ------------------------------------------------------------------ Flujos
// [desde, hasta, nombre, opciones]  opciones.route: ruta especial (ver ROUTES), opciones.re: retrabajo
const F = [
  ["S_start", "T_abrir"],
  ["T_abrir", "T_carta"],
  ["T_carta", "T_aceptar"],
  ["T_aceptar", "G_acepta"],
  ["G_acepta", "G_merge", "sí"],
  ["G_acepta", "E_rech", "no", { re: true }],
  ["S_alt", "T_pedir"],
  ["T_pedir", "G_alt1"],
  ["G_alt1", "T_legal"],
  ["G_alt1", "T_ctlsol"],
  ["T_legal", "G_alt2"],
  ["T_ctlsol", "G_alt2"],
  ["G_alt2", "T_valcarta"],
  ["T_valcarta", "G_merge"],
  ["G_merge", "G_via"],
  ["G_via", "G_m1", "mayor"],
  ["G_via", "G_m2", "paneles", { route: "paneles" }],
  ["G_via", "G_m3", "registro", { route: "registro" }],
  ["G_m1", "T_ante"],
  ["T_ante", "T_revante"],
  ["T_revante", "G_rev1"],
  ["G_rev1", "T_comite", "aprobado"],
  ["G_rev1", "T_corr1", "devuelto", { re: true }],
  ["T_corr1", "T_revante", null, { re: true, route: "corr1" }],
  ["T_comite", "T_dir"],
  ["T_dir", "G_dir"],
  ["G_dir", "T_cartadir", "aprobado", { exit: "bottom" }],
  ["G_dir", "G_m1", "devuelto", { re: true, route: "dir" }],
  ["T_cartadir", "G_m2"],
  ["G_m2", "T_tec"],
  ["T_tec", "G_areas"],
  ["G_areas", "G_m1", "sí", { re: true, route: "areas" }],
  ["G_areas", "G_m4", "no", { route: "areasNo" }],
  ["G_m4", "G_or1"],
  ["G_or1", "T_rarq"],
  ["G_or1", "T_ele"],
  ["G_or1", "T_hid"],
  ["G_or1", "T_pai"],
  ["T_rarq", "G_or2"],
  ["T_ele", "G_or2"],
  ["T_hid", "G_or2"],
  ["T_pai", "G_or2"],
  ["G_or2", "G_fav"],
  ["G_fav", "T_sello", "sí"],
  ["G_fav", "T_corr2", "no", { re: true }],
  ["T_corr2", "G_m4", null, { re: true, route: "corr2" }],
  ["T_sello", "T_qr"],
  ["T_qr", "T_autcon"],
  ["T_autcon", "G_m3"],
  ["G_m3", "T_reg"],
  ["T_reg", "G_p3"],
  ["G_p3", "T_regprop"],
  ["G_p3", "T_solini"],
  ["T_regprop", "G_p4"],
  ["T_solini", "G_p4"],
  ["G_p4", "T_noobj"],
  ["T_noobj", "T_lic"],
  ["T_lic", "G_p5"],
  ["G_p5", "T_bit"],
  ["G_p5", "T_pc"],
  ["G_p5", "T_insp"],
  ["T_pc", "T_men"],
  ["T_men", "G_pc"],
  ["G_pc", "T_pc", "sí", { re: true, route: "pc" }],
  ["G_pc", "G_p6", "no", { route: "pcNo" }],
  ["T_bit", "G_p6"],
  ["T_insp", "G_p6"],
  ["G_p6", "T_cierre"],
  ["T_cierre", "T_esc"],
  ["T_esc", "G_listo"],
  ["G_listo", "T_pend", "no", { re: true }],
  ["T_pend", "T_esc", null, { re: true, route: "pend" }],
  ["G_listo", "T_cert", "sí"],
  ["T_cert", "T_arch"],
  ["T_arch", "E_end"],
];

// ------------------------------------------------------------------ Notas (anotaciones de texto)
const NOTAS = [
  {
    id: "A_alt",
    lane: "leg",
    c: 5.6,
    w: 250,
    to: "T_legal",
    text: "Si el propietario no usa el CDE: Legal y Control de Obras confirman la propiedad y Arquitectura valida la carta firmada.",
  },
  {
    id: "A_via",
    lane: "con",
    c: 4.5,
    r: 1,
    w: 250,
    to: "G_via",
    text: "Vía mayor: obra nueva, remodelación y anexo. Paneles: paneles solares. Registro: mantenimiento, demolición y paisajismo.",
  },
  {
    id: "A_takeoff",
    lane: "arq",
    c: 12.8,
    r: 1,
    w: 240,
    to: "T_ante",
    text: "Takeoff en vivo contra la normativa: lo que falta bloquea el envío; lo que está fuera de norma solo avisa.",
  },
  {
    id: "A_carta",
    lane: "sis",
    c: 17.6,
    w: 220,
    to: "T_cartadir",
    text: "Sin la carta del Directorio no hay planos técnicos (control en la base de datos).",
  },
  {
    id: "A_paneles",
    lane: "ayd",
    c: 20.2,
    r: 1,
    w: 210,
    to: "G_or1",
    text: "Vía mayor: las tres disciplinas. Vía paneles: solo Eléctrica, con la ficha de instalación.",
  },
  {
    id: "A_sello",
    lane: "ayd",
    c: 24.6,
    r: 1,
    w: 230,
    to: "T_sello",
    text: "Solo Arquitectura sella, y solo con el dictamen favorable vigente de cada disciplina sobre esa versión.",
  },
  {
    id: "A_lic",
    lane: "ctl",
    c: 32.5,
    r: 1,
    w: 220,
    to: "T_lic",
    text: "Sin las dos aceptaciones del 01.05 no hay licencia. En la vía registro, Control valida el alcance.",
  },
  {
    id: "A_cierre",
    lane: "ctl",
    c: 41.6,
    r: 1,
    w: 250,
    to: "G_listo",
    text: "Bloquea lo incompleto: acta, as built, escombros, puntos de Mensura y modificaciones abiertas.",
  },
];

// ------------------------------------------------------------------ Disposición
const COLW = 158;
const ROWH = 106;
const LANE_PAD = 10;
const POOL_LABEL = 30;
const LANE_LABEL = 30;
const X0 = POOL_LABEL + LANE_LABEL + 70;
const SIZE = {
  start: [36, 36],
  end: [36, 36],
  user: [134, 88],
  service: [134, 88],
  esp: [136, 92],
  xor: [50, 50],
  and: [50, 50],
  or: [50, 50],
};

let y = 0;
const laneBox = {};
for (const lane of LANES) {
  const h = LANE_PAD * 2 + lane.rows * ROWH;
  laneBox[lane.id] = { y, h, tono: lane.tono };
  y += h;
}
const POOL_H = y;
const MAX_COL = Math.max(...N.map((n) => n.c));
const POOL_W = X0 + MAX_COL * COLW + 140;

const cx = (c) => X0 + c * COLW;
const rowY = (lane, r = 0) => laneBox[lane].y + LANE_PAD + ROWH / 2 + r * ROWH;
const laneTop = (lane) => laneBox[lane].y;

const byId = {};
for (const n of N) {
  const [w, h] = SIZE[n.t];
  n.w = w;
  n.h = h;
  n.x = cx(n.c);
  n.y = rowY(n.lane, n.r ?? 0);
  byId[n.id] = n;
}
const isGateway = (n) => ["xor", "and", "or"].includes(n.t);
const left = (n) => [n.x - n.w / 2, n.y];
const right = (n) => [n.x + n.w / 2, n.y];
const top = (n) => [n.x, n.y - n.h / 2];
const bottom = (n) => [n.x, n.y + n.h / 2];

// Rutas especiales: idas y vueltas largas por canales libres de cada carril.
const ROUTES = {
  paneles: (s, t) => [top(s), [s.x, rowY("prop")], [t.x, rowY("prop")], top(t)],
  registro: (s, t) => [bottom(s), [s.x, rowY("con")], left(t)],
  corr1: (s, t) => [left(s), [t.x, s.y], top(t)],
  dir: (s, t) => [top(s), [s.x, rowY("con", 1)], [t.x, rowY("con", 1)], bottom(t)],
  areas: (s, t) => [top(s), [s.x, laneTop("arq") + 14], [t.x, laneTop("arq") + 14], top(t)],
  areasNo: (s, t) => [bottom(s), [s.x, t.y], left(t)],
  corr2: (s, t) => [left(s), [t.x, s.y], top(t)],
  pc: (s, t) => {
    const yb = laneTop("men") + laneBox.men.h - 10;
    return [bottom(s), [s.x, yb], [t.x, yb], bottom(t)];
  },
  pcNo: (s, t) => [right(s), [t.x, s.y], bottom(t)],
  pend: (s, t) => [left(s), [t.x, s.y], top(t)],
};

function route(s, t, opts = {}) {
  if (opts.route) return ROUTES[opts.route](s, t);
  if (Math.abs(s.y - t.y) < 1) {
    return t.x > s.x ? [right(s), left(t)] : [left(s), right(t)];
  }
  const down = t.y > s.y;
  if (opts.exit === "bottom") return [bottom(s), [s.x, t.y], left(t)];
  if (opts.exit === "right") {
    const mx = (s.x + s.w / 2 + t.x - t.w / 2) / 2;
    return [right(s), [mx, s.y], [mx, t.y], left(t)];
  }
  // Compuerta que reparte: sale por arriba o por abajo y entra por la izquierda.
  if (isGateway(s) && Math.abs(s.x - t.x) > 1) {
    return [down ? bottom(s) : top(s), [s.x, t.y], left(t)];
  }
  if (isGateway(s)) return [down ? bottom(s) : top(s), down ? top(t) : bottom(t)];
  // Compuerta que junta: llega por la izquierda en horizontal y entra por arriba o por abajo.
  if (isGateway(t) && Math.abs(s.x - t.x) > 1) {
    return [right(s), [t.x, s.y], down ? top(t) : bottom(t)];
  }
  if (Math.abs(s.x - t.x) < 1) return [down ? bottom(s) : top(s), down ? top(t) : bottom(t)];
  const mx = (s.x + s.w / 2 + t.x - t.w / 2) / 2;
  return [right(s), [mx, s.y], [mx, t.y], left(t)];
}

// ------------------------------------------------------------------ XML
const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const r1 = (v) => Math.round(v);
const color = (tono) =>
  `bioc:stroke="${tono.stroke}" bioc:fill="${tono.fill}" color:border-color="${tono.stroke}" color:background-color="${tono.fill}"`;

const flows = F.map(([from, to, name, opts = {}], i) => ({
  id: `F_${i + 1}`,
  from,
  to,
  name,
  opts,
}));
const incoming = {};
const outgoing = {};
for (const f of flows) {
  (outgoing[f.from] ??= []).push(f.id);
  (incoming[f.to] ??= []).push(f.id);
}

const TAG = {
  start: "startEvent",
  end: "endEvent",
  user: "userTask",
  service: "serviceTask",
  xor: "exclusiveGateway",
  and: "parallelGateway",
  or: "inclusiveGateway",
  esp: "subProcess",
};
const TRIGGER = {
  message: "<bpmn:messageEventDefinition />",
  timer:
    '<bpmn:timerEventDefinition><bpmn:timeCycle xsi:type="bpmn:tFormalExpression">R/P1D</bpmn:timeCycle></bpmn:timerEventDefinition>',
  conditional:
    '<bpmn:conditionalEventDefinition><bpmn:condition xsi:type="bpmn:tFormalExpression">infraccion_detectada</bpmn:condition></bpmn:conditionalEventDefinition>',
};

const ind = (n) => " ".repeat(n);
const sem = [];
const di = [];
const subPlanes = [];

for (const n of N) {
  const name = n.name ? ` name="${esc(n.name)}"` : "";
  const refs = [
    ...(incoming[n.id] ?? []).map((f) => `${ind(6)}<bpmn:incoming>${f}</bpmn:incoming>`),
    ...(outgoing[n.id] ?? []).map((f) => `${ind(6)}<bpmn:outgoing>${f}</bpmn:outgoing>`),
  ];
  if (n.t === "esp") {
    const inner = [];
    const innerDi = [];
    const ids = n.inner.map((_, k) => `${n.id}_${k + 1}`);
    n.inner.forEach(([t, label], k) => {
      const id = ids[k];
      const inc = k > 0 ? `${ind(8)}<bpmn:incoming>${n.id}_F${k}</bpmn:incoming>\n` : "";
      const out =
        k < ids.length - 1 ? `${ind(8)}<bpmn:outgoing>${n.id}_F${k + 1}</bpmn:outgoing>\n` : "";
      const attrs = t === "start" ? ' isInterrupting="false"' : "";
      const body = `${inc}${out}${t === "start" ? `${ind(8)}${TRIGGER[n.trigger]}\n` : ""}`;
      inner.push(
        `${ind(6)}<bpmn:${TAG[t]} id="${id}" name="${esc(label)}"${attrs}>\n${body}${ind(6)}</bpmn:${TAG[t]}>`,
      );
      const [w, h] = SIZE[t];
      const x = 180 + k * 190;
      innerDi.push(
        `${ind(6)}<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}" ${color(TONO[LANES.find((l) => l.id === n.lane).tono])}>\n${ind(8)}<dc:Bounds x="${x - w / 2}" y="${200 - h / 2}" width="${w}" height="${h}" />\n${ind(6)}</bpmndi:BPMNShape>`,
      );
    });
    for (let k = 1; k < ids.length; k += 1) {
      const fid = `${n.id}_F${k}`;
      inner.push(
        `${ind(6)}<bpmn:sequenceFlow id="${fid}" sourceRef="${ids[k - 1]}" targetRef="${ids[k]}" />`,
      );
      const [w0] = SIZE[n.inner[k - 1][0]];
      const [w1] = SIZE[n.inner[k][0]];
      innerDi.push(
        `${ind(6)}<bpmndi:BPMNEdge id="${fid}_di" bpmnElement="${fid}">\n${ind(8)}<di:waypoint x="${180 + (k - 1) * 190 + w0 / 2}" y="200" />\n${ind(8)}<di:waypoint x="${180 + k * 190 - w1 / 2}" y="200" />\n${ind(6)}</bpmndi:BPMNEdge>`,
      );
    }
    sem.push(
      `${ind(4)}<bpmn:subProcess id="${n.id}"${name} triggeredByEvent="true">\n${inner.join("\n")}\n${ind(4)}</bpmn:subProcess>`,
    );
    subPlanes.push(
      `${ind(2)}<bpmndi:BPMNDiagram id="${n.id}_diagram">\n${ind(4)}<bpmndi:BPMNPlane id="${n.id}_plane" bpmnElement="${n.id}">\n${innerDi.join("\n")}\n${ind(4)}</bpmndi:BPMNPlane>\n${ind(2)}</bpmndi:BPMNDiagram>`,
    );
  } else {
    sem.push(
      `${ind(4)}<bpmn:${TAG[n.t]} id="${n.id}"${name}>\n${refs.join("\n")}\n${ind(4)}</bpmn:${TAG[n.t]}>`,
    );
  }
  const tono = TONO[laneBox[n.lane].tono];
  const expanded = n.t === "esp" ? ' isExpanded="false"' : "";
  const marker = isGateway(n) && n.t === "xor" ? ' isMarkerVisible="true"' : "";
  di.push(
    `${ind(6)}<bpmndi:BPMNShape id="${n.id}_di" bpmnElement="${n.id}"${expanded}${marker} ${color(tono)}>\n${ind(8)}<dc:Bounds x="${r1(n.x - n.w / 2)}" y="${r1(n.y - n.h / 2)}" width="${n.w}" height="${n.h}" />\n${ind(6)}</bpmndi:BPMNShape>`,
  );
}

for (const f of flows) {
  const s = byId[f.from];
  const t = byId[f.to];
  const name = f.name ? ` name="${esc(f.name)}"` : "";
  sem.push(
    `${ind(4)}<bpmn:sequenceFlow id="${f.id}"${name} sourceRef="${f.from}" targetRef="${f.to}" />`,
  );
  const pts = route(s, t, f.opts);
  const stroke = f.opts.re ? RETRABAJO : FLUJO;
  const wps = pts
    .map(([x, yy]) => `${ind(8)}<di:waypoint x="${r1(x)}" y="${r1(yy)}" />`)
    .join("\n");
  // Etiqueta junto al primer tramo: a la derecha de una salida vertical, encima de una horizontal.
  let label = "";
  if (f.name) {
    const [ax, ay] = pts[0];
    const [bx, by] = pts[1];
    const vertical = Math.abs(ax - bx) < 1;
    const w = Math.min(150, 12 + f.name.length * 5.4);
    const lines = Math.ceil((f.name.length * 5.4) / 140);
    const h = 14 * Math.max(1, lines);
    const lx = vertical ? ax + 6 : ax + 6;
    const ly = vertical ? (by > ay ? ay + 4 : ay - h - 4) : ay - h - 4;
    label = `\n${ind(8)}<bpmndi:BPMNLabel>\n${ind(10)}<dc:Bounds x="${r1(lx)}" y="${r1(ly)}" width="${r1(w)}" height="${h}" />\n${ind(8)}</bpmndi:BPMNLabel>`;
  }
  di.push(
    `${ind(6)}<bpmndi:BPMNEdge id="${f.id}_di" bpmnElement="${f.id}" bioc:stroke="${stroke}" color:border-color="${stroke}">\n${wps}${label}\n${ind(6)}</bpmndi:BPMNEdge>`,
  );
}

// Etiquetas de las compuertas, lejos de los flujos que entran o salen por arriba o por abajo.
const usados = {};
for (const f of flows) {
  const pts = route(byId[f.from], byId[f.to], f.opts);
  for (const [id, p] of [
    [f.from, pts[0]],
    [f.to, pts[pts.length - 1]],
  ]) {
    const n = byId[id];
    if (!isGateway(n)) continue;
    usados[id] ??= new Set();
    if (Math.abs(p[1] - (n.y - n.h / 2)) < 1) usados[id].add("top");
    if (Math.abs(p[1] - (n.y + n.h / 2)) < 1) usados[id].add("bottom");
    if (Math.abs(p[0] - (n.x + n.w / 2)) < 1) usados[id].add("right");
  }
}
for (const n of N.filter((g) => isGateway(g) && g.name)) {
  const w = Math.min(118, 14 + n.name.length * 5.6);
  const h = 14 * Math.ceil((n.name.length * 5.6) / (w - 8));
  const lado = usados[n.id] ?? new Set();
  let x = n.x - w / 2;
  let yy = n.y + n.h / 2 + 4;
  if (lado.has("bottom") && !lado.has("top")) yy = n.y - n.h / 2 - 4 - h;
  // Arriba y abajo ocupados: a la derecha si no sale nada por ahí; si no, a la izquierda.
  if (lado.has("bottom") && lado.has("top")) {
    // A la derecha va centrada (las etiquetas de los flujos quedan arriba y abajo).
    x = lado.has("right") ? n.x - n.w / 2 - w - 2 : n.x + n.w / 2 + 4;
    yy = lado.has("right") ? n.y - n.h / 2 - h + 4 : n.y - h / 2;
  }
  const i = di.findIndex((s) => s.includes(`id="${n.id}_di"`));
  di[i] = di[i].replace(
    `${ind(6)}</bpmndi:BPMNShape>`,
    `${ind(8)}<bpmndi:BPMNLabel>\n${ind(10)}<dc:Bounds x="${r1(x)}" y="${r1(yy)}" width="${r1(w)}" height="${h}" />\n${ind(8)}</bpmndi:BPMNLabel>\n${ind(6)}</bpmndi:BPMNShape>`,
  );
}

// Anotaciones y sus asociaciones.
for (const a of NOTAS) {
  const h = 18 + Math.ceil((a.text.length * 5.6) / (a.w - 16)) * 15;
  const ax = cx(a.c) - a.w / 2;
  const ay = rowY(a.lane, a.r ?? 0) - h / 2;
  sem.push(
    `${ind(4)}<bpmn:textAnnotation id="${a.id}">\n${ind(6)}<bpmn:text>${esc(a.text)}</bpmn:text>\n${ind(4)}</bpmn:textAnnotation>`,
  );
  sem.push(`${ind(4)}<bpmn:association id="${a.id}_as" sourceRef="${a.id}" targetRef="${a.to}" />`);
  di.push(
    `${ind(6)}<bpmndi:BPMNShape id="${a.id}_di" bpmnElement="${a.id}">\n${ind(8)}<dc:Bounds x="${r1(ax)}" y="${r1(ay)}" width="${a.w}" height="${r1(h)}" />\n${ind(6)}</bpmndi:BPMNShape>`,
  );
  const t = byId[a.to];
  // La asociación sale del borde más cercano de la nota hacia el centro del elemento.
  const fromX = t.x < ax ? ax : t.x > ax + a.w ? ax + a.w : t.x;
  const fromY = t.y < ay ? ay : ay + h;
  const toY = t.y < ay ? t.y + t.h / 2 : t.y - t.h / 2;
  const toX = t.y > ay && t.y < ay + h ? t.x + (t.x < ax ? t.w / 2 : -t.w / 2) : t.x;
  const toYY = t.y > ay && t.y < ay + h ? t.y : toY;
  const fromYY = t.y > ay && t.y < ay + h ? t.y : fromY;
  di.push(
    `${ind(6)}<bpmndi:BPMNEdge id="${a.id}_as_di" bpmnElement="${a.id}_as">\n${ind(8)}<di:waypoint x="${r1(fromX)}" y="${r1(fromYY)}" />\n${ind(8)}<di:waypoint x="${r1(toX)}" y="${r1(toYY)}" />\n${ind(6)}</bpmndi:BPMNEdge>`,
  );
}

// Carriles.
const laneXml = LANES.map((lane) => {
  const refs = N.filter((n) => n.lane === lane.id)
    .map((n) => `${ind(8)}<bpmn:flowNodeRef>${n.id}</bpmn:flowNodeRef>`)
    .join("\n");
  return `${ind(6)}<bpmn:lane id="L_${lane.id}" name="${esc(lane.name)}">\n${refs}\n${ind(6)}</bpmn:lane>`;
}).join("\n");
const laneDi = LANES.map((lane) => {
  const b = laneBox[lane.id];
  const tono = TONO[lane.tono];
  return `${ind(6)}<bpmndi:BPMNShape id="L_${lane.id}_di" bpmnElement="L_${lane.id}" isHorizontal="true" bioc:stroke="${tono.stroke}" bioc:fill="${tono.lane}" color:border-color="${tono.stroke}" color:background-color="${tono.lane}">\n${ind(8)}<dc:Bounds x="${POOL_LABEL}" y="${b.y}" width="${POOL_W - POOL_LABEL}" height="${b.h}" />\n${ind(6)}</bpmndi:BPMNShape>`;
}).join("\n");

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Trámite de obra del Costasur CDE en BPMN 2.0, con un carril por perfil.
     Generado por docs/guia/bpmn/generar-bpmn.mjs: edítelo ahí y vuelva a generarlo.
     Se abre en Camunda Modeler, bpmn.io, Signavio o Bizagi. -->
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bioc="http://bpmn.io/schema/bpmn/biocolor/1.0" xmlns:color="http://www.omg.org/spec/BPMN/non-normative/color/1.0" id="Costasur_CDE_tramite" targetNamespace="https://costasur.com/cde/bpmn" exporter="Costasur CDE (generar-bpmn.mjs)" exporterVersion="1.0">
  <bpmn:collaboration id="Colaboracion_tramite">
    <bpmn:participant id="P_tramite" name="Trámite de obra · Costasur CDE" processRef="Proceso_tramite" />
  </bpmn:collaboration>
  <bpmn:process id="Proceso_tramite" name="Trámite de obra" isExecutable="false">
    <bpmn:laneSet id="LaneSet_perfiles">
${laneXml}
    </bpmn:laneSet>
${sem.join("\n")}
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagrama_tramite" name="Trámite de obra">
    <bpmndi:BPMNPlane id="Plano_tramite" bpmnElement="Colaboracion_tramite">
      <bpmndi:BPMNShape id="P_tramite_di" bpmnElement="P_tramite" isHorizontal="true">
        <dc:Bounds x="0" y="0" width="${POOL_W}" height="${POOL_H}" />
      </bpmndi:BPMNShape>
${laneDi}
${di.join("\n")}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
${subPlanes.join("\n")}
</bpmn:definitions>
`;

const bpmnPath = join(here, "tramite-costasur.bpmn");
writeFileSync(bpmnPath, xml);

// Incrusta el XML en la página del visor (entre las marcas del <script type="text/xml">).
const pagePath = join(here, "..", "bpmn-tramite.html");
const page = readFileSync(pagePath, "utf8");
const marked = /(<script type="text\/xml" id="bpmn-xml">)[\s\S]*?(<\/script>)/;
if (!marked.test(page))
  throw new Error('No encuentro <script type="text/xml" id="bpmn-xml"> en bpmn-tramite.html');
// Con la sangría que deja Prettier, para que el formato de la página no cambie al regenerar.
const incrustado = xml
  .trimEnd()
  .split("\n")
  .map((linea) => (linea ? `      ${linea}` : linea))
  .join("\n");
writeFileSync(
  pagePath,
  page.replace(marked, (_, a, b) => `${a}\n${incrustado}\n    ${b}`),
);

console.log(`bpmn ${bpmnPath}`);
console.log(
  `${N.length} nodos, ${flows.length} flujos, ${LANES.length} carriles, ${NOTAS.length} notas`,
);
