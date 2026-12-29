// Genera el CDE poblado (R1.2): los 33 sectores reales de la Guía de áreas con ~700
// propiedades ficticias, sus propietarios, expedientes activos e historial.
//
//   node db/scripts/generate-casa-de-campo.mjs
//
// Salidas (versionadas; no editar a mano):
//   db/seed/03_casa_de_campo.sql             datos (determinista: semilla fija)
//   web/public/geo/sectores-casa-de-campo.geojson   nombre de cada sector (punto en el centro de sus propiedades)
//
// Cada villa se ubica sobre una edificación REAL segmentada por Google Open Buildings v3
// (db/seed/data/casa-de-campo-edificaciones.csv, CC BY 4.0); los solares, en terreno libre
// entre edificaciones. El sector de cada edificación es el de referencia más cercano: nodo de
// barrio o calle de OpenStreetMap (ODbL) o, si no existe, villas listadas en Google Maps con el
// nombre del sector (solo la coordenada). No se dibujan límites de sector ni de solar: no hay
// límites oficiales. Personas, correos, teléfonos y parcelas son ficticios.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPdf, sha256 } from "./demo-files.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SECTORS = JSON.parse(
  readFileSync(join(ROOT, "fixtures/costasur/datos/sectores.json"), "utf8"),
).items;

// [lat, lon, fuente]. OSM = nodo de barrio; OSM-calle = calle del sector; GM = referencia.
const LOCATION = {
  "costa-verde": [18.40611, -68.93201, "OSM"],
  "cacique-1": [18.40651, -68.92702, "OSM"],
  "punta-minitas-1": [18.39868, -68.9158, "OSM"],
  "la-barranca": [18.4215, -68.926, "GM"],
  cajuiles: [18.41578, -68.94238, "OSM-calle"],
  "los-lagos": [18.41065, -68.92084, "OSM"],
  "rancho-arriba": [18.41844, -68.92971, "OSM"],
  "bahia-minitas-1": [18.40305, -68.91356, "OSM-calle"],
  "punta-aguila-1": [18.41031, -68.94659, "GM"],
  "los-tamarindos": [18.41581, -68.9135, "OSM"],
  "los-limones": [18.40438, -68.91161, "OSM"],
  "el-vivero": [18.4197, -68.9174, "GM"],
  "los-mangos": [18.41079, -68.91731, "OSM"],
  "los-naranjos": [18.40626, -68.91117, "OSM"],
  vistamar: [18.40795, -68.90879, "OSM"],
  riomar: [18.41686, -68.8906, "OSM"],
  "las-palmas": [18.4112, -68.9038, "GM"],
  costamar: [18.41424, -68.93922, "OSM"],
  "vista-chavon": [18.41386, -68.8979, "GM"],
  "rio-arriba": [18.41922, -68.90113, "GM"],
  "boca-chavon": [18.409, -68.90186, "GM"],
  "el-valle": [18.40534, -68.90661, "OSM"],
  "las-lomas": [18.4176, -68.8955, "GM"],
  "bahia-chavon-1": [18.40052, -68.90895, "OSM"],
  "la-catalina": [18.42487, -68.93462, "OSM"],
  "la-vereda": [18.42205, -68.93822, "OSM"],
  "dye-fore": [18.42343, -68.89119, "GM"],
  "los-flamboyanes": [18.434, -68.8897, "GM"],
  "vista-lagos": [18.43284, -68.89363, "GM"],
  "caleton-zona-a": [18.428, -68.958, "GM"],
  "caleton-zona-b": [18.424, -68.956, "GM"],
  "caleton-zona-c": [18.4195, -68.9545, "GM"],
  "caleton-zona-d": [18.4155, -68.953, "GM"],
};
const SOURCE_LABEL = {
  OSM: "OpenStreetMap (barrio)",
  "OSM-calle": "OpenStreetMap (calle del sector)",
  GM: "Referencia de Google Maps (villas listadas con el nombre del sector)",
};

// ---------------------------------------------------------------- utilidades
function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261121);
const int = (min, max) => min + Math.floor(rand() * (max - min + 1));
const pick = (list) => list[Math.floor(rand() * list.length)];
const uuid = (prefix, n) => `${prefix}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const q = (value) =>
  value === null || value === undefined ? "null" : `'${String(value).replaceAll("'", "''")}'`;
const strip = (s) =>
  s
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .replace(/[^a-z]+/g, ".");

const FIRST = [
  "Laura",
  "Carlos",
  "María",
  "José",
  "Ana",
  "Luis",
  "Carmen",
  "Pedro",
  "Isabel",
  "Rafael",
  "Lucía",
  "Andrés",
  "Elena",
  "Jorge",
  "Patricia",
  "Miguel",
  "Sofía",
  "Fernando",
  "Valeria",
  "Ricardo",
  "Gabriela",
  "Héctor",
  "Daniela",
  "Alberto",
  "Natalia",
  "Eduardo",
  "Camila",
  "Roberto",
  "Paula",
  "Francisco",
  "Michael",
  "Sarah",
  "John",
  "Emily",
  "Giulia",
  "Marco",
  "Claire",
  "Thomas",
  "Olivia",
  "Henry",
];
const LAST = [
  "Méndez",
  "Rosario",
  "Peña",
  "Batista",
  "Guzmán",
  "Almonte",
  "Cabrera",
  "Ferreira",
  "Núñez",
  "Valdez",
  "Herrera",
  "Castillo",
  "Matos",
  "Polanco",
  "Santana",
  "Reyes",
  "Espaillat",
  "Bonetti",
  "Vicini",
  "Cordero",
  "Lithgow",
  "Carter",
  "Whitman",
  "Ross",
  "Bianchi",
  "Moretti",
  "Laurent",
  "Dubois",
  "Hoffman",
  "Keller",
  "Sánchez",
  "Taveras",
  "Pichardo",
  "Brea",
];
const STUDIOS = [
  "Estudio Ficticio Caribe",
  "Taller Arquitectura Chavón",
  "Arquitectos del Este",
  "Atelier Minitas",
  "Oficina Lagos & Asociados",
  "Estudio Costa Verde",
  "Diseño Barranca",
  "Arquitectura Vistamar",
  "Proyectos La Vereda",
  "Estudio Río Arriba",
];
const BUILDERS = [
  "Constructora Ejemplo Caribe",
  "Obras del Este Ficticia",
  "Edificaciones Minitas",
  "Constructora Chavón",
  "Grupo Constructor Lagos",
  "Ingeniería Costa Verde",
  "Construcciones Palmar",
  "Obras Altos Ficticias",
];

// ---------------------------------------------------------------- personas ficticias
const people = [];
const usedEmails = new Set();
const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

/** La etapa de un sector se escribe en romanos: «Cacique 1» → «Cacique I» (autor, 27/11/2026). */
function stageName(sector) {
  return sector.replace(/ (\d+)$/, (_, n) => ` ${ROMAN[Number(n)] ?? n}`);
}

/** Nombre real de una propiedad: sector (etapa en romanos) y número de villa con #: «Cacique I #13». */
function numbered(sector, n) {
  return `${stageName(sector)} #${n}`;
}

function person(prefix, n, role, domain, name, dept) {
  let email = `${strip(name)}@${domain}`;
  let k = 2;
  while (usedEmails.has(email)) email = `${strip(name)}${k++}@${domain}`;
  usedEmails.add(email);
  const p = {
    id: uuid(prefix, n),
    email,
    name,
    phone: `809-555-${String(1000 + n).slice(-4)}`,
    role,
    dept,
  };
  people.push(p);
  return p;
}
const architects = STUDIOS.map((studio, i) =>
  person(
    "c1000000",
    i + 1,
    "arquitecto",
    "estudios.test",
    `Arq. ${pick(FIRST)} ${pick(LAST)}`,
    "arquitectura",
  ),
);
const contractors = BUILDERS.map((builder, i) =>
  person("c1100000", i + 1, "contratista", "constructoras.test", `${builder} SRL`, null),
);

// Personal ficticio de los departamentos (la persona demo de cada uno también cuenta).
const STAFF_PLAN = [
  ["arquitectura", "revision_tecnica", 4, "Arq."],
  // Dos supervisores en total, como el equipo real de Control de Obras: la persona demo y uno más.
  ["control_obras", "control_obras", 1, "Insp."],
  ["mensura", "mensura", 3, "Agrim."],
  ["legal", "legal", 2, "Lic."],
  ["electrica", "electrica", 2, "Ing."],
  ["hidrosanitaria", "hidrosanitaria", 2, "Ing."],
  ["paisajismo", "paisajismo", 2, "Arq."],
];
const DEMO_STAFF = {
  arquitectura: "a0000000-0000-4000-8000-000000000006",
  control_obras: "a0000000-0000-4000-8000-000000000007",
  legal: "a0000000-0000-4000-8000-000000000008",
  electrica: "a0000000-0000-4000-8000-000000000009",
  hidrosanitaria: "a0000000-0000-4000-8000-00000000000a",
  paisajismo: "a0000000-0000-4000-8000-00000000000b",
  mensura: "a0000000-0000-4000-8000-00000000000c",
};
const staff = {};
let staffSeq = 0;
for (const [dept, role, count, title] of STAFF_PLAN) {
  staff[dept] = [DEMO_STAFF[dept]];
  for (let i = 0; i < count; i++) {
    staffSeq += 1;
    staff[dept].push(
      person(
        "c1400000",
        staffSeq,
        role,
        "costasur.test",
        `${title} ${pick(FIRST)} ${pick(LAST)}`,
        dept,
      ).id,
    );
  }
}

// ---------------------------------------------------------------- propiedades
const properties = [];
const owners = [];
let ownerSeq = 0;
function newOwner() {
  ownerSeq += 1;
  const o = person(
    "c1200000",
    ownerSeq,
    "propietario",
    "propietarios.test",
    `${pick(FIRST)} ${pick(LAST)} ${pick(LAST)}`,
    null,
  );
  owners.push(o);
  return o;
}

const ADJ = {
  mar: [
    "punta-minitas-1",
    "bahia-minitas-1",
    "bahia-chavon-1",
    "costamar",
    "caleton-zona-a",
    "caleton-zona-b",
    "caleton-zona-c",
    "caleton-zona-d",
    "vistamar",
  ],
  lago: ["los-lagos", "vista-lagos"],
  golf: ["dye-fore", "costa-verde", "cacique-1", "la-catalina", "la-vereda"],
};
const adjacencyOf = (sectorId) =>
  Object.entries(ADJ).find(([, ids]) => ids.includes(sectorId))?.[0] ?? null;

const geo = { type: "FeatureCollection", name: "sectores-casa-de-campo", features: [] };
const M_LAT = 111_320;

// ---------------------------------------------------------------- edificaciones reales
// Google Open Buildings v3 (scripts/geo/fetch-open-buildings.mjs): centroides de las
// edificaciones segmentadas en imágenes satelitales. Cada villa se pone sobre una de ellas.
const BUILDINGS = readFileSync(join(ROOT, "db/seed/data/casa-de-campo-edificaciones.csv"), "utf8")
  .trim()
  .split("\n")
  .slice(1)
  .map((line) => {
    const [lat, lon, area, confidence] = line.split(",").map(Number);
    return { lat, lon, area, confidence, sector: null };
  });
const metersBetween = (a, b) => {
  const x = (b.lon - a.lon) * M_LAT * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  const y = (b.lat - a.lat) * M_LAT;
  return Math.hypot(x, y);
};
// Una vivienda plausible: ni caseta ni hotel, y segmentación con confianza suficiente.
const isHouse = (b) => b.area >= 150 && b.area <= 1500 && b.confidence >= 0.7;
const MAX_SECTOR_RADIUS = 380;

// Cada edificación pertenece al sector de referencia más cercano (Voronoi), si está a menos
// de MAX_SECTOR_RADIUS metros de su punto de referencia.
const CENTERS = SECTORS.map((s) => ({ id: s.id, lat: LOCATION[s.id][0], lon: LOCATION[s.id][1] }));
for (const b of BUILDINGS) {
  let best = null;
  let bestDistance = Infinity;
  for (const c of CENTERS) {
    const d = metersBetween(b, c);
    if (d < bestDistance) [best, bestDistance] = [c.id, d];
  }
  if (bestDistance <= MAX_SECTOR_RADIUS) b.sector = best;
}

/** Punto libre (sin edificación a menos de 28 m) dentro del área ocupada por el sector. */
function emptySpot(sectorId, center, spread, taken) {
  // Todas las edificaciones cercanas, también las de sectores vecinos o sin sector.
  const all = BUILDINGS.filter((b) => metersBetween(b, center) <= spread + 150);
  for (let attempt = 0; attempt < 600; attempt++) {
    const r = spread * Math.sqrt(rand());
    const a = rand() * 2 * Math.PI;
    const spot = {
      lat: center.lat + (Math.sin(a) * r) / M_LAT,
      lon: center.lon + (Math.cos(a) * r) / (M_LAT * Math.cos((center.lat * Math.PI) / 180)),
    };
    const nearest = (list) => Math.min(...list.map((b) => metersBetween(b, spot)));
    if (all.length && nearest(all) < 28) continue;
    if (taken.length && nearest(taken) < 28) continue;
    // Que no caiga en el mar ni lejos de las casas: a menos de 90 m de alguna edificación.
    if (all.length && nearest(all) > 90) continue;
    return spot;
  }
  return null;
}

const villaSpots = new Map(); // sectorId -> viviendas libres (más cercanas al centro primero)
for (const sector of SECTORS) {
  const [lat, lon, source] = LOCATION[sector.id];
  const center = { lat, lon };
  const houses = BUILDINGS.filter((b) => b.sector === sector.id && isHouse(b)).sort(
    (a, b) => metersBetween(a, center) - metersBetween(b, center),
  );
  // Cuántas propiedades: 15–30, pero nunca más villas de las que hay construidas.
  const count = Math.max(6, Math.min(int(15, 30), Math.floor(houses.length / 0.8)));
  const villaCount = Math.min(Math.round(count * 0.8), houses.length);
  const chosen = houses.slice(0, villaCount);
  villaSpots.set(sector.id, houses.slice(villaCount));
  const spread = Math.max(80, ...chosen.map((b) => metersBetween(b, center)));
  const lotSpots = [];
  for (let i = 0; i < count - villaCount; i++) {
    const spot = emptySpot(sector.id, center, spread, [...chosen, ...lotSpots]);
    if (spot) lotSpots.push(spot);
  }

  const code = sector.nombre
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/-+$/, "");
  const placed = [
    ...chosen.map((b) => ({ ...b, build: "villa" })),
    ...lotSpots.map((p) => ({ ...p, build: "solar" })),
  ];
  placed.forEach((spot, index) => {
    const i = index + 1;
    const isVillaPoint = sector.es_punto_de_villa;
    // Área del solar estimada a partir de la huella construida (ocupación del 15–28 %).
    const area =
      spot.build === "villa"
        ? Math.round(spot.area / (0.15 + rand() * 0.13))
        : isVillaPoint
          ? int(350, 900)
          : int(1100, 3200);
    const front = Math.round(Math.sqrt(area) * (0.8 + rand() * 0.4));
    const owner = owners.length > 20 && rand() < 0.18 ? pick(owners) : newOwner();
    const kind = spot.build === "villa" ? (isVillaPoint ? "Punto de villa" : "Villa") : "Solar";
    const label = numbered(sector.nombre, i);
    properties.push({
      id: uuid("c2000000", properties.length + 1),
      code: `${code}-${String(i).padStart(3, "0")}`,
      type: isVillaPoint ? "punto_de_villa" : "solar",
      build: spot.build,
      sector,
      label,
      name: `${kind} ${label} (demo)`,
      owner,
      area,
      front,
      depth: Math.round(area / front),
      adjacent: adjacencyOf(sector.id),
      elevation: +(5 + rand() * 30).toFixed(2),
      drop: +(rand() * 3).toFixed(2),
      lat: +spot.lat.toFixed(7),
      lon: +spot.lon.toFixed(7),
      cadastral: `Parcela ficticia ${int(100, 999)}-${String.fromCharCode(65 + int(0, 7))}`,
    });
  });

  // Sin polígono (no hay límites oficiales): una etiqueta en el centro de sus propiedades.
  if (placed.length) {
    const lat = placed.reduce((t, p) => t + p.lat, 0) / placed.length;
    const lon = placed.reduce((t, p) => t + p.lon, 0) / placed.length;
    geo.features.push({
      type: "Feature",
      properties: {
        id: sector.id,
        name: sector.nombre,
        typology: sector.tipologia,
        is_villa_point: sector.es_punto_de_villa,
        location_source: SOURCE_LABEL[source],
        properties: placed.length,
      },
      geometry: { type: "Point", coordinates: [+lon.toFixed(6), +lat.toFixed(6)] },
    });
  }
}

/** Siguiente vivienda real libre de un sector (caso F-27 y activos demo). */
function takeHouse(sectorId) {
  const spot = villaSpots.get(sectorId)?.shift();
  if (!spot) throw new Error(`sin viviendas libres en ${sectorId}`);
  return { lat: +spot.lat.toFixed(7), lon: +spot.lon.toFixed(7) };
}

// Caso ficticio F-27 de los fixtures (Formulario 01.01 con 47,8 % de construcción).
const limones = SECTORS.find((s) => s.id === "los-limones");
const f27Owner = person(
  "c1300000",
  1,
  "propietario",
  "ejemplo.test",
  "Laura Isabel Méndez Ortiz",
  null,
);
f27Owner.email = "laura.mendez@ejemplo.test";
const f27 = {
  id: uuid("c2100000", 1),
  code: "LOS-LIMONES-F27",
  type: "solar",
  build: "villa",
  sector: limones,
  label: "Los Limones F-27",
  name: "Villa Los Limones F-27 (demo)",
  owner: f27Owner,
  area: 1850,
  front: 37,
  depth: 50,
  adjacent: null,
  elevation: 12.4,
  drop: 0.8,
  ...takeHouse("los-limones"),
  cadastral: "Parcela ficticia F-27",
};
properties.push(f27);

// Activos demo del seed 01 (los usan las pruebas y las personas): villas sobre una vivienda
// real de su sector y lotes en terreno libre, igual que el resto del inventario.
const DEMO_MOVES = [
  ["DEMO-VILLA-001", "punta-aguila-1", "villa"],
  ["DEMO-VILLA-002", "costamar", "villa"],
  ["DEMO-VILLA-003", "los-mangos", "villa"],
  ["DEMO-VILLA-004", "las-palmas", "villa"],
  ["DEMO-VILLA-005", "dye-fore", "villa"],
  ["DEMO-LOTE-006", "riomar", "solar"],
  ["DEMO-LOTE-007", "riomar", "solar"],
  ["DEMO-LOTE-008", "vista-chavon", "solar"],
  ["DEMO-LOTE-009", "vista-chavon", "solar"],
  ["DEMO-LOTE-010", "rio-arriba", "solar"],
].map(([code, sectorId, build]) => {
  if (build === "villa") return { code, ...takeHouse(sectorId) };
  const [lat, lon] = LOCATION[sectorId];
  const taken = properties.filter((p) => p.sector.id === sectorId);
  const spot = emptySpot(sectorId, { lat, lon }, 200, taken);
  if (!spot) throw new Error(`sin terreno libre en ${sectorId}`);
  taken.push({ ...spot, sector: { id: sectorId } });
  properties.push({ sector: { id: sectorId }, lat: spot.lat, lon: spot.lon, demoOnly: true });
  return { code, lat: +spot.lat.toFixed(7), lon: +spot.lon.toFixed(7) };
});
// Los marcadores provisionales de los lotes demo no son propiedades nuevas.
for (let i = properties.length - 1; i >= 0; i--)
  if (properties[i].demoOnly) properties.splice(i, 1);

// ---------------------------------------------------------------- expedientes
const projects = [];
const members = [];
const licenses = [];
const events = [];
const sanctions = [];
const CONTROL = "a0000000-0000-4000-8000-000000000007";
const ADMIN = "a0000000-0000-4000-8000-000000000001";

const villas = properties.filter((p) => p.build === "villa" && p !== f27);
const lots = properties.filter((p) => p.build === "solar");
const used = new Set();
const take = (pool, filter = () => true) => {
  const candidates = pool.filter((p) => !used.has(p.id) && filter(p));
  const p = pick(candidates);
  used.add(p.id);
  return p;
};

const TITLES = {
  obra_nueva: [
    "Construcción de villa unifamiliar",
    "Villa de dos niveles con piscina",
    "Residencia nueva",
  ],
  remodelacion: [
    "Remodelación de cocina y terraza",
    "Ampliación de segundo nivel",
    "Remodelación integral",
  ],
  anexo: ["Casa de huéspedes", "Pérgola y área de piscina", "Anexo de servicio"],
  paneles_solares: ["Instalación de paneles solares"],
  mantenimiento: ["Mantenimiento de techos", "Pintura exterior y sellado", "Impermeabilización"],
  demolicion: ["Demolición de anexo existente"],
  paisajismo: ["Rediseño de paisajismo"],
};
const STATUS = {
  autorizacion_inicial: "en_revision",
  anteproyecto: "en_revision",
  revision_tecnica: "en_revision",
  directorio: "en_revision",
  planos_tecnicos: "en_revision",
  inicio_obra: "aprobado",
  cierre: "finalizada",
};

let projectSeq = 0;
function addProject(property, type, phase, opts = {}) {
  projectSeq += 1;
  const id = uuid("c3000000", projectSeq);
  const architect = pick(architects);
  const contractor = pick(contractors);
  const startedDaysAgo = opts.startedDaysAgo ?? int(20, 300);
  const status =
    opts.status ??
    (phase === "obra_activa"
      ? rand() < 0.1
        ? "critica"
        : "obra_activa"
      : phase === "archivo"
        ? "archivada"
        : STATUS[phase]);
  const project = {
    id,
    property,
    code: `${property.code}-${opts.year ?? 2026}-${String(projectSeq).padStart(4, "0")}`,
    // El expediente se reconoce por su propiedad real y lleva la marca demo (autor, 27/11/2026).
    title: `${property.label} (demo) — ${opts.title ?? pick(TITLES[type])}`,
    type,
    phase,
    cde:
      phase === "archivo"
        ? "archive"
        : ["obra_activa", "cierre", "inicio_obra"].includes(phase)
          ? "published"
          : "shared",
    status,
    progress:
      phase === "obra_activa" ? int(8, 92) : phase === "cierre" || phase === "archivo" ? 100 : 0,
    createdDaysAgo: opts.createdDaysAgo ?? startedDaysAgo + int(30, 120),
    startedDaysAgo: ["inicio_obra", "obra_activa", "cierre", "archivo"].includes(phase)
      ? startedDaysAgo
      : null,
  };
  project.architect = architect.id;
  project.contractor = contractor.id;
  projects.push(project);
  const ownerStatus = "active";
  members.push([id, property.owner.id, "propietario", ownerStatus]);
  if (
    !["mantenimiento", "demolicion", "paisajismo"].includes(type) ||
    phase !== "autorizacion_inicial"
  ) {
    members.push([
      id,
      architect.id,
      "arquitecto",
      phase === "autorizacion_inicial" ? "pending" : "active",
    ]);
  }
  if (["inicio_obra", "obra_activa", "cierre", "archivo"].includes(phase)) {
    members.push([id, contractor.id, "contratista", "active"]);
  }
  if (["obra_activa", "cierre", "archivo"].includes(phase) || opts.license) {
    licenses.push({
      project: id,
      number: `LIC-${project.code}`,
      status: opts.license?.status ?? (phase === "archivo" ? "expired" : "issued"),
      issuedDaysAgo: startedDaysAgo,
      expiresInDays: opts.license?.expiresInDays ?? 365 - startedDaysAgo,
    });
  }
  return { project, contractor };
}

const PHASES = [
  ["autorizacion_inicial", 10, ["obra_nueva", "remodelacion", "anexo"]],
  ["anteproyecto", 15, ["obra_nueva", "remodelacion", "anexo"]],
  ["planos_tecnicos", 12, ["obra_nueva", "remodelacion", "anexo", "paneles_solares"]],
  ["inicio_obra", 8, ["obra_nueva", "remodelacion", "mantenimiento", "demolicion", "paisajismo"]],
  ["obra_activa", 60, ["obra_nueva", "remodelacion", "anexo", "mantenimiento", "paneles_solares"]],
  ["cierre", 5, ["obra_nueva", "remodelacion"]],
];
for (const [phase, count, types] of PHASES) {
  for (let i = 0; i < count; i++) {
    const type = pick(types);
    const property = type === "obra_nueva" ? take(lots) : take(villas);
    addProject(property, type, phase);
  }
}

// Casos sembrados a propósito ------------------------------------------------------
addProject(f27, "remodelacion", "anteproyecto", {
  title: "Ampliación de estudio en segundo nivel y terraza techada",
  createdDaysAgo: 25,
});
addProject(
  take(villas, (p) => p.type === "punto_de_villa"),
  "anexo",
  "anteproyecto",
  {
    title: "Área anexa al punto de villa (validación de límites)",
  },
);
addProject(take(villas), "remodelacion", "obra_activa", {
  title: "Remodelación con licencia vencida sin prórroga",
  startedDaysAgo: 400,
  license: { status: "issued", expiresInDays: -35 },
});
const repeat = addProject(take(villas), "obra_nueva", "obra_activa", {
  title: "Obra con reincidencia de infracciones",
  startedDaysAgo: 210,
});
for (const [daysAgo, status] of [
  [120, "resolved"],
  [20, "issued"],
]) {
  sanctions.push({
    project: repeat.project.id,
    recipient: repeat.contractor.id,
    title: "Escombros fuera del área de obra",
    description: `Infracción de logística e higiene (Manual 2026 §9.3)${status === "issued" ? ". Reincidencia: el monto de referencia se duplica." : "."}`,
    status,
    daysAgo,
  });
}

// Historial: ~30 % de las villas con una obra cerrada y archivada; algunas con cambio de dueño.
for (const villa of villas) {
  if (rand() < 0.3) {
    const years = int(3, 18);
    addProject(villa, rand() < 0.7 ? "obra_nueva" : "remodelacion", "archivo", {
      year: 2026 - years,
      startedDaysAgo: years * 365,
      createdDaysAgo: years * 365 + 90,
    });
    if (rand() < 0.08) {
      const last = projects.at(-1);
      sanctions.push({
        project: last.id,
        recipient:
          members.find((m) => m[0] === last.id && m[2] === "contratista")?.[1] ??
          pick(contractors).id,
        title: "Trabajo fuera de horario",
        description: "Sanción saldada dentro del plazo de 5 días hábiles.",
        status: "resolved",
        daysAgo: years * 365 - 60,
      });
    }
  }
  if (rand() < 0.1) {
    const previous = newOwner();
    events.push({
      property: villa.id,
      previous: previous.id,
      current: villa.owner.id,
      daysAgo: int(400, 3000),
    });
  }
}

// ---------------------------------------------------------------- trabajo de los departamentos
// El CDE es de revisión e inspección: Arquitectura y las disciplinas dictaminan documentos;
// Control de Obras y Mensura inspeccionan cumplimiento. Cada expediente activo tiene un
// responsable por departamento y trabajo pendiente o hecho con fechas reales (algunos atrasados).
const reviewerRows = []; // [projectId, departmentSlug, reviewerId]
const docRows = [];
const reviewRows = [];
const inspectionRows = [];
const requestRows = [];
let docSeq = 0;

/** Responsable: el primer miembro del departamento acumula más carga (y más atrasos). */
const pickReviewer = (dept) => (rand() < 0.35 ? staff[dept][1] : pick(staff[dept]));
function assign(project, dept) {
  const reviewer = pickReviewer(dept);
  reviewerRows.push([project.id, dept, reviewer]);
  return reviewer;
}

/** Documento con su versión v1 (PDF determinista que escribe demo-files.mjs). */
function addDocument(project, category, title, { published, submittedDaysAgo, dept, reviewer }) {
  docSeq += 1;
  const documentId = uuid("c4000000", docSeq);
  const versionId = `d0000000-0000-4000-8000-${(0xc50000000000 + docSeq).toString(16)}`;
  const filename = `${category}.pdf`;
  const pdf = buildPdf({
    title,
    category,
    versionNumber: 1,
    projectCode: project.code,
    projectTitle: project.title,
    filename,
    versionId,
  });
  const reviewedDaysAgo = published ? Math.max(1, submittedDaysAgo - int(2, 12)) : null;
  docRows.push({
    documentId,
    versionId,
    project,
    category,
    title,
    filename,
    size: pdf.length,
    checksum: sha256(pdf),
    state: published ? "published" : "shared",
    submittedDaysAgo,
    reviewedDaysAgo,
  });
  if (published) {
    reviewRows.push({
      project: project.id,
      versionId,
      dept,
      reviewer,
      stage: [
        "electrico",
        "hidrosanitario",
        "paisajismo",
        "arquitectonico",
        "estructural",
      ].includes(category)
        ? "planos_tecnicos"
        : category === "autorizacion"
          ? "autorizacion"
          : "anteproyecto",
      daysAgo: reviewedDaysAgo,
    });
  }
}

const FINDINGS = [
  "Retiros frontal y laterales conformes con la guía del sector.",
  "Replanteo de límites conforme; NPT verificado contra la cota de referencia.",
  "Muro perimetral excede el lindero 0,40 m: se notifica al contratista.",
  "Altura de cumbrera dentro del máximo del sector.",
  "Verja de obra fuera de especificación (juntas mayores de 7 cm).",
  "Huella construida conforme con el plano aprobado.",
];

let inspectionSeq = 0;
const milestoneRows = [];
const findingRows = [];
const MILESTONES = ["limites_npt", "zapata", "excavacion_relleno", "losas", "techo_niveles"];
const FINDING_TITLES = [
  "Muro perimetral fuera del lindero",
  "Verja de obra fuera de especificación",
  "Escombros fuera del área de obra",
  "Retiro lateral menor al aprobado",
  "Trabajo fuera de horario",
  "Equipo mecánico sin ocultar",
];

function addInspection(project, type, dept, inspector, kind) {
  const created = int(3, 40);
  inspectionSeq += 1;
  const row = {
    id: uuid("c6000000", inspectionSeq),
    project: project.id,
    type,
    inspector,
    createdDaysAgo: created,
  };
  if (kind === "completed") {
    Object.assign(row, {
      status: "completed",
      scheduledDaysAgo: Math.max(1, created - int(2, 8)),
      findings: pick(FINDINGS),
    });
    row.completedDaysAgo = row.scheduledDaysAgo;
    // Cartel de obra: lo comprueba el inspector de Control de Obras en cada visita.
    if (dept === "control_obras") row.signPosted = rand() < 0.6;
  } else if (kind === "scheduled") {
    // Unas en el futuro, otras con la fecha ya pasada sin hacerse (atrasadas).
    Object.assign(row, { status: "scheduled", scheduledDaysAgo: int(-10, 9) });
  } else {
    Object.assign(row, { status: "requested", createdDaysAgo: int(1, 22) });
  }
  inspectionRows.push(row);
  return row;
}

for (const project of projects.filter((p) => p.phase !== "archivo")) {
  const phase = project.phase;
  if (phase === "autorizacion_inicial") {
    const rv = assign(project, "arquitectura");
    addDocument(project, "autorizacion", "Carta de autorización del propietario", {
      published: false,
      submittedDaysAgo: int(1, 25),
      dept: "arquitectura",
      reviewer: rv,
    });
  } else if (phase === "anteproyecto") {
    const rv = assign(project, "arquitectura");
    for (const [category, title] of [
      ["formulario_entrega", "Formulario de Entrega 01.01"],
      ["calculo_areas", "Plano de cálculo de áreas"],
      ["planta_nivel", "Planta arquitectónica · 1er nivel"],
      ["elevaciones", "Elevaciones"],
    ]) {
      const published = rand() < 0.45;
      addDocument(project, category, title, {
        published,
        submittedDaysAgo: published ? int(18, 60) : int(1, 30),
        dept: "arquitectura",
        reviewer: rv,
      });
    }
  } else if (phase === "planos_tecnicos") {
    const reviewers = Object.fromEntries(
      ["arquitectura", "electrica", "hidrosanitaria", "paisajismo"].map((d) => [
        d,
        assign(project, d),
      ]),
    );
    const sheets =
      project.type === "paneles_solares"
        ? [
            ["contrato_energia", "Contrato de energía solar", "arquitectura"],
            ["electrico", "Planos eléctricos de paneles", "electrica"],
          ]
        : [
            ["arquitectonico", "Planos arquitectónicos", "arquitectura"],
            ["estructural", "Planos estructurales", "arquitectura"],
            ["electrico", "Planos eléctricos", "electrica"],
            ["hidrosanitario", "Planos hidrosanitarios", "hidrosanitaria"],
            ["paisajismo", "Plano de paisajismo", "paisajismo"],
          ];
    sheets.forEach(([category, title, dept], index) => {
      const published = index < 2 ? rand() < 0.8 : rand() < 0.35;
      addDocument(project, category, title, {
        published,
        submittedDaysAgo: published ? int(15, 55) : int(1, 28),
        dept,
        reviewer: reviewers[dept],
      });
    });
  } else if (phase === "inicio_obra") {
    assign(project, "control_obras");
    const surveyor = assign(project, "mensura");
    requestRows.push({
      project: project.id,
      requestedBy: project.contractor,
      type: "inicio_obra",
      createdDaysAgo: int(1, 10),
    });
    addInspection(project, "topografica", "mensura", surveyor, "requested");
  } else if (phase === "obra_activa") {
    const inspector = assign(project, "control_obras");
    const surveyor = assign(project, "mensura");
    addInspection(project, "topografica", "mensura", surveyor, "completed");
    // Visitas de inspección: una por semana (no todas se cumplen) durante las últimas semanas.
    // Una de cada cuatro obras todavía no ha recibido ninguna (cobertura < 100 %).
    const control = [];
    if (rand() < 0.75) {
      for (let week = 0; week < 6; week++) {
        if (rand() < 0.88) {
          const visit = addInspection(
            project,
            pick(["control_obras", "tecnica"]),
            "control_obras",
            inspector,
            "completed",
          );
          const daysAgo = week * 7 + int(1, 5);
          Object.assign(visit, {
            createdDaysAgo: daysAgo + int(2, 6),
            scheduledDaysAgo: daysAgo,
            completedDaysAgo: daysAgo,
          });
          control.push(visit);
        }
      }
    }
    // Hitos ejecutados; unos verificados por una inspección y otros todavía no.
    MILESTONES.slice(0, int(1, 4)).forEach((key, index) => {
      const verifier = control[0] ?? null;
      milestoneRows.push({
        project: project.id,
        key,
        executedDaysAgo: 60 - index * 12 + int(0, 8),
        reportedBy: project.contractor,
        inspection: verifier && rand() < 0.65 ? verifier.id : null,
        inspector,
      });
    });
    // Hallazgos de las inspecciones: cerrados, abiertos en plazo y abiertos vencidos.
    for (const i of control) {
      if (rand() < 0.18) {
        const state = rand();
        const opened = i.completedDaysAgo;
        findingRows.push({
          project: project.id,
          inspection: i.id,
          reporter: inspector,
          title: pick(FINDING_TITLES),
          openedDaysAgo: opened,
          dueInDays: 14 - opened,
          resolvedDaysAgo: state < 0.55 ? Math.max(0, opened - int(1, 9)) : null,
        });
      }
    }
    if (rand() < 0.4) {
      requestRows.push({
        project: project.id,
        requestedBy: project.contractor,
        type: "inspeccion_tecnica",
        createdDaysAgo: int(1, 12),
        followUp: rand() < 0.5 ? inspector : null,
      });
    }
    const next = rand();
    if (next < 0.45)
      addInspection(project, "control_obras", "control_obras", inspector, "scheduled");
    else if (next < 0.75) addInspection(project, "topografica", "mensura", surveyor, "requested");
  } else if (phase === "cierre") {
    const inspector = assign(project, "control_obras");
    addInspection(project, "control_obras", "control_obras", inspector, "scheduled");
  }
}

// Comité de Diseño y Directorio (R2.3) -------------------------------------------
// Al final del generador para no mover la secuencia aleatoria de lo anterior. Las sesiones
// las calcula la BD (internal.next_*_session) a partir de la fecha del reset.
const boardCases = [
  // [fase, días desde que entró al Comité, recomendación del Comité]
  ["revision_tecnica", 3, null],
  ["revision_tecnica", 5, null],
  ["directorio", 12, "favorable"],
  ["directorio", 26, "condicionada"],
].map(([phase, waited, recommendation]) => {
  // Un solar sin construir solo admite obra nueva (0085). Se consume el mismo sorteo que antes
  // para no mover el resto del poblado generado.
  const lot = take(lots);
  pick(["obra_nueva", "remodelacion"]);
  const { project } = addProject(lot, "obra_nueva", phase, {
    createdDaysAgo: waited + 40,
  });
  // Responsable en Arquitectura, como el resto de expedientes activos.
  assign(project, "arquitectura");
  return { project, phase, waited, recommendation };
});

// ---------------------------------------------------------------- SQL
const L = [];
L.push(`-- =============================================================================
-- Seed 03 · Casa de Campo poblado (R1.2). GENERADO por db/scripts/generate-casa-de-campo.mjs:
-- no editar a mano. Todo es ficticio: personas, correos (.test), teléfonos (555), parcelas.
-- ${properties.length} propiedades en ${SECTORS.length} sectores, ${people.length} perfiles,
-- ${projects.filter((p) => p.phase !== "archivo").length} expedientes activos y ${projects.filter((p) => p.phase === "archivo").length} archivados.
-- =============================================================================
`);
L.push("insert into public.profiles (id, email, display_name, phone, status, is_demo) values");
L.push(
  people
    .map((p) => `  (${q(p.id)}, ${q(p.email)}, ${q(p.name)}, ${q(p.phone)}, 'active', false)`)
    .join(",\n") + ";\n",
);
L.push("insert into public.user_roles (user_id, role_key, department_id, granted_by)");
L.push("select r.user_id::uuid, r.role_key, d.id, " + q(ADMIN) + "\nfrom (values");
L.push(people.map((p) => `  (${q(p.id)}, ${q(p.role)}, ${q(p.dept)})`).join(",\n"));
L.push(
  ") as r (user_id, role_key, department_slug)\nleft join public.departments d on d.slug = r.department_slug;\n",
);

L.push(`insert into public.properties
  (id, property_code, property_type, build_status, sector_id, sector, name, address, owner_user_id,
   area_m2, lot_front_m, lot_depth_m, adjacent_to, mean_elevation_m, elevation_drop_m,
   cadastral_designation, latitude, longitude, status, data_source) values`);
L.push(
  properties
    .map(
      (p) =>
        `  (${q(p.id)}, ${q(p.code)}, ${q(p.type)}, ${q(p.build)}, ${q(p.sector.id)}, ${q(p.sector.nombre)}, ${q(p.name)}, ` +
        `${q(`Sector ${stageName(p.sector.nombre)}, Casa de Campo`)}, ${q(p.owner.id)}, ${p.area}, ${p.front}, ${p.depth}, ${q(p.adjacent)}, ` +
        `${p.elevation}, ${p.drop}, ${q(p.cadastral)}, ${p.lat}, ${p.lon}, 'active', 'Inventario ficticio generado (ubicación aproximada)')`,
    )
    .join(",\n") + ";\n",
);

// Es un ajuste de los datos demo, no una corrección del activo: no se registra en su historial.
L.push("-- Activos demo del seed 01: ubicación sobre vivienda real o terreno libre de su sector.");
L.push("alter table public.properties disable trigger properties_history;");
L.push(
  DEMO_MOVES.map(
    (m) =>
      `update public.properties set latitude = ${m.lat}, longitude = ${m.lon} where property_code = ${q(m.code)};`,
  ).join("\n"),
);
L.push("alter table public.properties enable trigger properties_history;\n");

L.push(`insert into public.projects
  (id, property_id, project_code, title, project_type, phase, cde_status, operational_status,
   progress_percent, created_by, start_date, target_end_date, created_at) values`);
L.push(
  projects
    .map(
      (p) =>
        `  (${q(p.id)}, ${q(p.property.id)}, ${q(p.code)}, ${q(p.title)}, ${q(p.type)}, ${q(p.phase)}, ${q(p.cde)}, ${q(p.status)}, ` +
        `${p.progress}, ${q(p.property.owner.id)}, ${p.startedDaysAgo === null ? "null" : `current_date - ${p.startedDaysAgo}`}, ` +
        `${p.startedDaysAgo === null ? "null" : `current_date - ${p.startedDaysAgo} + 365`}, now() - interval '${p.createdDaysAgo} days')`,
    )
    .join(",\n") + ";\n",
);

L.push(
  "insert into public.project_members (project_id, user_id, membership_role, status, invited_by, approved_by) values",
);
L.push(
  members
    .map(
      ([project, user, role, status]) =>
        `  (${q(project)}, ${q(user)}, ${q(role)}, ${q(status)}, ${q(ADMIN)}, ${status === "active" ? q(ADMIN) : "null"})`,
    )
    .join(",\n") + ";\n",
);

// --- Comité de Diseño y Directorio ------------------------------------------------
L.push("-- Expedientes en el Comité de Diseño y en el Directorio (R2.3), sin decisión todavía.");
L.push(
  "insert into public.project_board_reviews (project_id, stage, session_at, decision, comment, decided_at, created_at) values",
);
L.push(
  boardCases
    .flatMap(({ project, phase, waited, recommendation }) => {
      const entered = `now() - interval '${waited} days'`;
      if (phase === "revision_tecnica") {
        return [
          `  (${q(project.id)}, 'comite', internal.next_committee_session(now()), null, null, null, ${entered})`,
        ];
      }
      const decided = `now() - interval '${waited - 7} days'`;
      const comment =
        recommendation === "condicionada" ? q("Reducir el alero frontal a 1,20 m.") : "null";
      return [
        `  (${q(project.id)}, 'comite', ${decided}, ${q(recommendation)}, ${comment}, ${decided}, ${entered})`,
        `  (${q(project.id)}, 'directorio', internal.next_board_session(now()), null, null, null, ${decided})`,
      ];
    })
    .join(",\n") + ";\n",
);

// --- Trabajo de los departamentos ------------------------------------------------
L.push("-- Responsable de cada expediente activo en cada departamento.");
L.push(
  "insert into public.project_reviewers (project_id, department_id, reviewer_id, assigned_by, assigned_at)",
);
L.push(
  "select r.project_id::uuid, d.id, r.reviewer_id::uuid, " +
    q(ADMIN) +
    ", now() - interval '60 days'\nfrom (values",
);
L.push(reviewerRows.map(([p, d, r]) => `  (${q(p)}, ${q(d)}, ${q(r)})`).join(",\n"));
L.push(
  ") as r (project_id, department_slug, reviewer_id)\njoin public.departments d on d.slug = r.department_slug;\n",
);

L.push(
  "insert into public.documents (id, project_id, category, title, description, cde_state, visible_to_owner, created_by, created_at) values",
);
L.push(
  docRows
    .map(
      (d) =>
        `  (${q(d.documentId)}, ${q(d.project.id)}, ${q(d.category)}, ${q(d.title)}, null, ${q(d.state)}, ` +
        `${d.state === "published"}, ${q(d.project.architect)}, now() - interval '${d.submittedDaysAgo} days')`,
    )
    .join(",\n") + ";\n",
);
L.push(`insert into public.document_versions
  (id, document_id, version_number, original_filename, storage_path, mime_type, file_size_bytes,
   checksum_sha256, cde_state, uploaded_by, submitted_at, reviewed_at, approved_at, created_at) values`);
L.push(
  docRows
    .map((d) => {
      const reviewed =
        d.reviewedDaysAgo === null ? "null" : `now() - interval '${d.reviewedDaysAgo} days'`;
      return (
        `  (${q(d.versionId)}, ${q(d.documentId)}, 1, ${q(d.filename)}, ` +
        `${q(`${d.project.id}/${d.documentId}/${d.versionId}_${d.filename}`)}, 'application/pdf', ${d.size}, ` +
        `${q(d.checksum)}, ${q(d.state)}, ${q(d.project.architect)}, now() - interval '${d.submittedDaysAgo} days', ` +
        `${reviewed}, ${reviewed}, now() - interval '${d.submittedDaysAgo} days')`
      );
    })
    .join(",\n") + ";\n",
);
L.push(`update public.documents d set current_version_id = v.id
from public.document_versions v
where v.document_id = d.id and d.id::text like 'c4000000-%';
`);
L.push(
  "insert into public.reviews (project_id, document_version_id, department_id, reviewer_id, workflow_stage, decision, comment, created_at)",
);
L.push(
  "select r.project_id::uuid, r.version_id::uuid, d.id, r.reviewer_id::uuid, r.stage, 'aprobado', 'Conforme con la normativa del sector.', now() - make_interval(days => r.days_ago)\nfrom (values",
);
L.push(
  reviewRows
    .map(
      (r) =>
        `  (${q(r.project)}, ${q(r.versionId)}, ${q(r.dept)}, ${q(r.reviewer)}, ${q(r.stage)}, ${r.daysAgo})`,
    )
    .join(",\n"),
);
L.push(
  ") as r (project_id, version_id, department_slug, reviewer_id, stage, days_ago)\njoin public.departments d on d.slug = r.department_slug;\n",
);

L.push(
  "insert into public.inspections (id, project_id, inspection_type, inspector_id, scheduled_at, completed_at, status, findings, site_sign_posted, created_at) values",
);
L.push(
  inspectionRows
    .map((i) => {
      const scheduled =
        i.scheduledDaysAgo === undefined ? "null" : `now() - interval '${i.scheduledDaysAgo} days'`;
      const completed =
        i.completedDaysAgo === undefined ? "null" : `now() - interval '${i.completedDaysAgo} days'`;
      return (
        `  (${q(i.id)}, ${q(i.project)}, ${q(i.type)}, ${q(i.inspector)}, ${scheduled}, ${completed}, ${q(i.status)}, ` +
        `${q(i.findings ?? null)}, ${i.signPosted ?? "null"}, now() - interval '${i.createdDaysAgo} days')`
      );
    })
    .join(",\n") + ";\n",
);

L.push(
  "insert into public.contractor_requests (project_id, requested_by, request_type, status, description, follow_up_id, created_at) values",
);
L.push(
  requestRows
    .map(
      (r) =>
        `  (${q(r.project)}, ${q(r.requestedBy)}, ${q(r.type)}, 'submitted', ` +
        `${q(r.type === "inicio_obra" ? "Solicitud de inicio de obra con cronograma adjunto." : "Solicitud de inspección antes de continuar con el siguiente hito.")}, ` +
        `${q(r.followUp ?? null)}, now() - interval '${r.createdDaysAgo} days')`,
    )
    .join(",\n") + ";\n",
);

L.push(
  "insert into public.project_milestones (project_id, milestone_key, executed_at, reported_by, verified_at, verified_inspection_id, verified_by) values",
);
L.push(
  milestoneRows
    .map(
      (m) =>
        `  (${q(m.project)}, ${q(m.key)}, current_date - ${m.executedDaysAgo}, ${q(m.reportedBy)}, ` +
        `${m.inspection ? `now() - interval '${Math.max(1, m.executedDaysAgo - 3)} days'` : "null"}, ${q(m.inspection)}, ${q(m.inspection ? m.inspector : null)})`,
    )
    .join(",\n") + ";\n",
);

// Hallazgos (incidencias nacidas de una inspección). Sin notificaciones: son datos de partida.
L.push("alter table public.incidents disable trigger incidents_notify;");
L.push(
  "insert into public.incidents (project_id, reporter_id, assigned_to, severity, status, title, description, resolution, inspection_id, created_at, due_at, resolved_at) values",
);
L.push(
  findingRows
    .map((f) => {
      const resolved = f.resolvedDaysAgo !== null;
      return (
        `  (${q(f.project)}, ${q(f.reporter)}, ${q(f.reporter)}, 'medium', ${q(resolved ? "resolved" : "open")}, ${q(f.title)}, ` +
        `'Hallazgo de la inspección de cumplimiento; el contratista debe corregirlo.', ${q(resolved ? "Corregido y verificado en sitio." : null)}, ` +
        `${q(f.inspection)}, now() - interval '${f.openedDaysAgo} days', now() + interval '${f.dueInDays} days', ` +
        `${resolved ? `now() - interval '${f.resolvedDaysAgo} days'` : "null"})`
      );
    })
    .join(",\n") + ";",
);
L.push("alter table public.incidents enable trigger incidents_notify;\n");

L.push(
  "insert into public.licenses (project_id, license_type, license_number, status, issued_by, issued_at, expires_at) values",
);
L.push(
  licenses
    .map(
      (l) =>
        `  (${q(l.project)}, 'inicio_obra', ${q(l.number)}, ${q(l.status)}, ${q(CONTROL)}, now() - interval '${l.issuedDaysAgo} days', current_date + (${l.expiresInDays}))`,
    )
    .join(",\n") + ";\n",
);

if (sanctions.length) {
  L.push(`insert into public.project_enforcement_actions
  (project_id, action_type, status, title, description, recipient_id, created_by, issued_by, issued_at,
   due_at, resolved_by, resolved_at, resolution, created_at) values`);
  L.push(
    sanctions
      .map(
        (s) =>
          `  (${q(s.project)}, 'sancion', ${q(s.status)}, ${q(s.title)}, ${q(s.description)}, ${q(s.recipient)}, ${q(CONTROL)}, ${q(CONTROL)}, ` +
          `now() - interval '${s.daysAgo} days', now() - interval '${s.daysAgo - 7} days', ` +
          `${s.status === "resolved" ? q(CONTROL) : "null"}, ${s.status === "resolved" ? `now() - interval '${s.daysAgo - 5} days'` : "null"}, ` +
          `${s.status === "resolved" ? q("Pagada por los canales de Costasur.") : "null"}, now() - interval '${s.daysAgo} days')`,
      )
      .join(",\n") + ";\n",
  );
}

if (events.length) {
  L.push(
    "insert into public.property_events (property_id, actor_id, event_type, changes, comment, created_at) values",
  );
  L.push(
    events
      .map(
        (e) =>
          `  (${q(e.property)}, ${q(ADMIN)}, 'ownership_change', ` +
          `jsonb_build_object('owner_user_id', jsonb_build_object('old', ${q(e.previous)}, 'new', ${q(e.current)})), ` +
          `'Traspaso registrado (histórico ficticio)', now() - interval '${e.daysAgo} days')`,
      )
      .join(",\n") + ";\n",
  );
}

// Registro de Obra 01.05 (R3.1) ---------------------------------------------------
// Los expedientes generados en inicio de obra con contratista llevan su registro a medio
// llenar: unos esperan la aceptación del propietario y otros las comprobaciones de Control de
// Obras. Datos sintéticos y sin azar (no desplaza nada de lo anterior).
L.push("-- Registro de Obra 01.05 (R3.1) de los expedientes en inicio de obra con contratista.");
L.push(`with cases as (
  select pr.id, pr.project_type, pm.user_id,
         row_number() over (order by pr.project_code) as k
  from public.projects pr
  join lateral (
    select m.user_id from public.project_members m
    where m.project_id = pr.id and m.membership_role = 'contratista' and m.status = 'active'
    order by m.created_at, m.id limit 1
  ) pm on true
  where pr.phase = 'inicio_obra' and pr.id::text like 'c3000000-%'
)
insert into public.works_registrations (
  project_id, contractor_id, work_type, estimated_end_date, contractor_tax_id,
  contractor_representative, platform_code, owner_accepted_at, contractor_accepted_at,
  no_objection_at, induction_required, created_at)
select id, user_id, internal.default_work_type(project_type),
       current_date + 240 + (k % 5)::integer * 30,
       format('1-00-%s-1', lpad(k::text, 5, '0')),
       'Representante de obra (ficticio)',
       format('PC-2026-%s', lpad(k::text, 4, '0')),
       case when k % 2 = 0 then now() - interval '2 days' end,
       now() - interval '3 days',
       case when k % 3 = 0 then now() - interval '1 day' end,
       internal.contractor_is_new(user_id, id),
       now() - interval '4 days'
from cases
on conflict (project_id) do nothing;
`);

// Mensura: puntos de control (R3.2) -----------------------------------------------
// Las obras activas generadas de la vía mayor llevan sus primeros puntos verificados y el
// siguiente solicitado: unos dentro del plazo de 10 días hábiles y otros vencidos, para que la
// agenda de Mensura y el escalado tengan casos. Sin azar (no desplaza nada de lo anterior).
L.push("-- Mensura (R3.2): puntos verificados y el siguiente solicitado en las obras activas.");
L.push(`with works as (
  select pr.id, pm.user_id as contractor,
         row_number() over (order by pr.project_code) as k
  from public.projects pr
  join lateral (
    select m.user_id from public.project_members m
    where m.project_id = pr.id and m.membership_role = 'contratista' and m.status = 'active'
    order by m.created_at, m.id limit 1
  ) pm on true
  where pr.phase = 'obra_activa' and pr.id::text like 'c3000000-%'
    and pr.project_type in ('obra_nueva', 'remodelacion', 'anexo')
),
points as (
  select clave, ord::integer as ord
  from kb.settings s, jsonb_array_elements(s.value -> 'puntos') with ordinality as x(p, ord),
       lateral (select p ->> 'clave' as clave) c
  where s.key = 'mensura' and not coalesce((p ->> 'aparte')::boolean, false)
),
done as (
  select w.id, w.contractor, p.clave, p.ord, w.k
  from works w join points p on p.ord <= (w.k % 5)::integer
)
insert into public.survey_requests (
  project_id, checkpoint_key, status, requested_by, requested_at, requested_for, details,
  short_notice, response_due, scheduled_on, result, result_at, findings, created_at)
select id, clave, 'realizada', contractor, now() - make_interval(days => 90 - ord * 12),
       (now() - make_interval(days => 76 - ord * 12))::date,
       'Solicitud de inspección topográfica (ficticia).', false,
       internal.add_business_days((now() - make_interval(days => 90 - ord * 12))::date, 10),
       (now() - make_interval(days => 80 - ord * 12))::date,
       case when (k + ord) % 4 = 0 then 'con_observaciones' else 'conforme' end,
       now() - make_interval(days => 80 - ord * 12),
       case when (k + ord) % 4 = 0 then 'Corregir el replanteo indicado en sitio (ficticio).' end,
       now() - make_interval(days => 90 - ord * 12)
from done
union all
select w.id, p.clave, 'solicitada', w.contractor,
       now() - make_interval(days => case when w.k % 3 = 0 then 18 else 3 end),
       (now() + make_interval(days => case when w.k % 3 = 0 then 0 else 16 end))::date,
       'Solicitud de inspección topográfica (ficticia).', w.k % 4 = 1,
       internal.add_business_days((now() - make_interval(days => case when w.k % 3 = 0 then 18 else 3 end))::date, 10),
       null, null, null, null,
       now() - make_interval(days => case when w.k % 3 = 0 then 18 else 3 end)
from works w join points p on p.ord = (w.k % 5)::integer + 1;
`);

// Sanciones con catálogo (R3.5) -----------------------------------------------------
// Las sanciones históricas generadas llevan su infracción del catálogo, la reincidencia, el
// monto de referencia y su estado de pago: las resueltas se saldaron; las abiertas quedan
// pendientes o, vencido el plazo, cargadas a la cuenta (lo marca la revisión diaria). Sin azar.
L.push("-- Sanciones (R3.5): infracción del catálogo, reincidencia y monto de referencia.");
L.push(`with coded as (
  select e.id, e.status, e.issued_at,
         case e.title when 'Escombros fuera del área de obra' then 'M-9.3-24'
                      when 'Trabajo fuera de horario' then 'M-9.3-17' end as code,
         e.project_id
  from public.project_enforcement_actions e
  where e.action_type = 'sancion' and e.project_id::text like 'c3000000-%'
),
numbered as (
  select c.*, row_number() over (partition by c.project_id, c.code order by c.issued_at, c.id) as n
  from coded c where c.code is not null
)
update public.project_enforcement_actions e
   set infraction_code = n.code, quantity = 1, occurrence = n.n,
       reference_amount_usd = i.reference_amount_usd * case when n.n > 1 then 2 else 1 end,
       payment_due = internal.add_business_days(n.issued_at::date, 5),
       settlement = case when n.status = 'resolved' then 'saldada' else 'pendiente' end,
       settled_at = case when n.status = 'resolved' then e.resolved_at end
  from numbered n join kb.infractions i on i.code = n.code
 where e.id = n.id;
`);

// Vigencia y estatus (R3.3) -------------------------------------------------------
// Fecha de compra sintética de cada activo generado (0 a 9 años, determinista por código) y
// una primera revisión diaria: vence lo vencido, avisa a 60/30/15 días y deja las propuestas
// solar → villa para Control de Obras (no cambia ningún estatus).
L.push("-- Vigencia y estatus (R3.3): fecha de compra sintética y primera revisión diaria.");
L.push(`update public.properties
   set acquired_on = current_date - (abs(hashtext(property_code)) % 2400)
 where id::text like 'c2000000-%';
select app.run_daily_checks();
`);

// Historial normativo para la analítica (R4.5) -------------------------------------
// Ficticio y determinista (hashtext del id, sin azar), para que los paneles y la analítica del
// TFM tengan historia que medir. Supuestos (no son datos de Costasur):
//  - Comité y Directorio: cada expediente de la vía mayor que pasó de anteproyecto tiene su
//    sesión del Comité (una a dos semanas después de entrar) y la decisión del Directorio (una a
//    tres semanas después; una semana más si el Comité condicionó).
//  - Sanciones del catálogo en las cuatro secciones del Manual §9, con reincidencia.
//  - Algunas inspecciones de Mensura fallaron la primera vez («no conforme») antes de la buena.
L.push("-- Historial normativo para la analítica (R4.5): ficticio y determinista.");
L.push(`with mayor as (
  select pr.id, abs(hashtext(pr.id::text)) as k,
         least(pr.created_at + make_interval(days => 25 + abs(hashtext(pr.id::text)) % 30),
               now() - interval '60 days') as entered
  from public.projects pr
  where pr.id::text like 'c3000000-%'
    and pr.project_type in ('obra_nueva', 'remodelacion', 'anexo')
    and pr.phase in ('planos_tecnicos', 'inicio_obra', 'obra_activa', 'cierre', 'archivo')
    and not exists (select 1 from public.project_board_reviews b where b.project_id = pr.id)
),
dated as (
  select id, k, entered,
         entered + make_interval(days => 7 + k % 8) as committee_at,
         case when k % 6 = 0 then 'condicionada' else 'favorable' end as recommendation
  from mayor
)
insert into public.project_board_reviews (project_id, stage, session_at, decision, comment, decided_at, created_at)
select id, 'comite', committee_at, recommendation,
       case when recommendation = 'condicionada' then 'Ajustar retiros y alero (ficticio).' end,
       committee_at, entered
from dated
union all
select id, 'directorio', d_at, 'aprobado', null, d_at, committee_at
from (select *, committee_at + make_interval(
             days => 7 + (k / 7) % 15 + case when recommendation = 'condicionada' then 7 else 0 end) as d_at
      from dated) x;

with catalog as (
  select code, unit, description, row_number() over (order by code) - 1 as i, count(*) over () as n
  from kb.infractions
),
works as (
  select pr.id, pr.phase, pr.created_at, abs(hashtext(pr.id::text)) as k,
         (select pm.user_id from public.project_members pm
           where pm.project_id = pr.id and pm.status = 'active'
             and pm.membership_role in ('contratista', 'arquitecto')
           order by pm.membership_role desc, pm.created_at limit 1) as recipient,
         (select pm.user_id from public.project_members pm
           where pm.project_id = pr.id and pm.status = 'active' and pm.membership_role = 'control_obras'
           order by pm.created_at limit 1) as control
  from public.projects pr
  where pr.id::text like 'c3000000-%' and pr.phase in ('obra_activa', 'cierre', 'archivo')
),
picked as (
  select w.*, s.n as nth
  from works w cross join generate_series(1, 2) s(n)
  where w.recipient is not null and w.control is not null
    and (w.k % 3 = 0 and s.n = 1 or w.k % 9 = 0 and s.n = 2)
)
insert into public.project_enforcement_actions (
  project_id, action_type, status, title, description, recipient_id, created_by, issued_by,
  issued_at, resolved_at, infraction_code, quantity, created_at)
select p.id, 'sancion',
       case when p.phase = 'obra_activa' and (p.k + p.nth) % 4 = 0 then 'issued' else 'resolved' end,
       left(c.description, 160), c.description || ' (sanción ficticia)', p.recipient, p.control, p.control,
       x.at,
       case when p.phase = 'obra_activa' and (p.k + p.nth) % 4 = 0 then null else x.at + interval '4 days' end,
       c.code,
       case c.unit when 'por_semana' then 1 + p.k % 3 when 'por_m2' then 5 + p.k % 20 else 1 end,
       x.at
from picked p
join catalog c on c.i = (p.k / 3 + p.nth * 7) % c.n
cross join lateral (
  select case when p.phase = 'archivo'
              then least(p.created_at + make_interval(days => 90 + (p.k % 200)::integer), now() - interval '30 days')
              else now() - make_interval(days => 5 + ((p.k + p.nth * 11) % 60)::integer) end as at
) x;

with numbered as (
  select e.id, e.status, e.issued_at, e.quantity, e.infraction_code,
         row_number() over (partition by e.project_id, e.infraction_code order by e.issued_at, e.id) as n
  from public.project_enforcement_actions e
  where e.infraction_code is not null and e.project_id::text like 'c3000000-%'
)
update public.project_enforcement_actions e
   set occurrence = n.n,
       reference_amount_usd = i.reference_amount_usd * coalesce(n.quantity, 1) * case when n.n > 1 then 2 else 1 end,
       payment_due = internal.add_business_days(n.issued_at::date, 5),
       settlement = case when n.status = 'resolved' then 'saldada'
                         when internal.add_business_days(n.issued_at::date, 5) < current_date then 'cargada_cuenta'
                         else 'pendiente' end,
       settled_at = case when n.status = 'resolved' then e.resolved_at end
  from numbered n join kb.infractions i on i.code = n.infraction_code
 where e.id = n.id and e.occurrence is null;

insert into public.survey_requests (
  project_id, checkpoint_key, status, requested_by, requested_at, requested_for, details,
  short_notice, response_due, scheduled_on, result, result_at, findings, created_at)
select r.project_id, r.checkpoint_key, 'realizada', r.requested_by, r.requested_at - interval '14 days',
       r.requested_for - 14, r.details, false, r.response_due - 14, r.scheduled_on - 14, 'no_conforme',
       r.result_at - interval '14 days', 'Replanteo fuera de tolerancia: corregir y volver a solicitar (ficticio).',
       r.created_at - interval '14 days'
from public.survey_requests r
where r.status = 'realizada' and r.project_id::text like 'c3000000-%' and abs(hashtext(r.id::text)) % 4 = 0;
`);

writeFileSync(join(ROOT, "db/seed/03_casa_de_campo.sql"), L.join("\n"));
writeFileSync(
  join(ROOT, "web/public/geo/sectores-casa-de-campo.geojson"),
  JSON.stringify(geo, null, 1) + "\n",
);
console.log(
  `propiedades ${properties.length} · perfiles ${people.length} · expedientes ${projects.length} ` +
    `(activos ${projects.filter((p) => p.phase !== "archivo").length}) · licencias ${licenses.length} · ` +
    `sanciones ${sanctions.length} · traspasos ${events.length} · documentos ${docRows.length} · ` +
    `inspecciones ${inspectionRows.length} · responsables ${reviewerRows.length} · ` +
    `hitos ${milestoneRows.length} · hallazgos ${findingRows.length}`,
);
