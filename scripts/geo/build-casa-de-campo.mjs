// Genera web/public/geo/casa-de-campo.geojson: capa de contexto de Casa de Campo (La Romana)
// a partir de OpenStreetMap (© colaboradores de OpenStreetMap, licencia ODbL).
//
// Uso: node scripts/geo/build-casa-de-campo.mjs
// Descarga solo los elementos listados (API pública de OSM, pocas peticiones, con pausa).
// No se inventa nada: lo que no está en OSM (p. ej. The Links) no se dibuja.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const out = join(root, "web", "public", "geo", "casa-de-campo.geojson");
const UA = "costasur-cde/0.1 (TFM; generacion de capa de contexto)";

/** Polígonos de OSM: tipo de elemento, id, nombre mostrado y categoría de la capa. */
const AREAS = [
  { type: "relation", id: 16868487, name: "Teeth of the Dog", kind: "golf" },
  { type: "way", id: 198907138, name: "Dye Fore", kind: "golf" },
  { type: "way", id: 273339293, name: "Aeropuerto Internacional La Romana", kind: "airport" },
  { type: "way", id: 371958291, name: "Playa Minitas", kind: "beach" },
  { type: "way", id: 758630613, name: "Casa de Campo Resort & Villas", kind: "resort" },
];

/** Puntos de interés con coordenadas de OSM (nodo o resultado de Nominatim). */
const PLACES = [
  {
    name: "La Marina Casa de Campo",
    kind: "marina",
    lat: 18.4005,
    lon: -68.90076,
    source: "osm node 3213289768",
  },
  {
    name: "Altos de Chavón",
    kind: "landmark",
    lat: 18.4212507,
    lon: -68.8917269,
    source: "nominatim (place=village)",
  },
  {
    name: "Anfiteatro Altos de Chavón",
    kind: "landmark",
    lat: 18.4206621,
    lon: -68.8900203,
    source: "nominatim (amenity=theatre)",
  },
  {
    name: "Casa de Campo",
    kind: "village",
    lat: 18.4163009,
    lon: -68.9232404,
    source: "osm node 2110576737",
  },
  {
    name: "Bahía Minitas",
    kind: "bay",
    lat: 18.40089,
    lon: -68.91504,
    source: "osm node 3755010805",
  },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchFull(type, id) {
  const url = `https://api.openstreetmap.org/api/0.6/${type}/${id}/full.json`;
  const response = await fetch(url, { headers: { "User-Agent": UA } });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return (await response.json()).elements;
}

function wayCoords(way, nodes) {
  return way.nodes.map((ref) => {
    const node = nodes.get(ref);
    return [node.lon, node.lat];
  });
}

/** Une vías por sus extremos hasta cerrar anillos (multipolígonos de OSM). */
function assembleRings(segments) {
  const rings = [];
  const pending = segments.map((segment) => [...segment]);
  while (pending.length) {
    let ring = pending.shift();
    let extended = true;
    while (extended && !samePoint(ring[0], ring.at(-1))) {
      extended = false;
      for (let i = 0; i < pending.length; i++) {
        const seg = pending[i];
        if (samePoint(ring.at(-1), seg[0])) ring = ring.concat(seg.slice(1));
        else if (samePoint(ring.at(-1), seg.at(-1)))
          ring = ring.concat([...seg].reverse().slice(1));
        else continue;
        pending.splice(i, 1);
        extended = true;
        break;
      }
    }
    if (samePoint(ring[0], ring.at(-1)) && ring.length >= 4) rings.push(ring);
  }
  return rings;
}

const samePoint = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
const round = (ring) => ring.map(([lon, lat]) => [Number(lon.toFixed(6)), Number(lat.toFixed(6))]);

function toGeometry(area, elements) {
  const nodes = new Map(elements.filter((e) => e.type === "node").map((e) => [e.id, e]));
  const ways = new Map(elements.filter((e) => e.type === "way").map((e) => [e.id, e]));
  if (area.type === "way") {
    const coords = wayCoords(ways.get(area.id), nodes);
    const closed = samePoint(coords[0], coords.at(-1));
    return closed
      ? { type: "Polygon", coordinates: [round(coords)] }
      : { type: "LineString", coordinates: round(coords) };
  }
  const relation = elements.find((e) => e.type === "relation" && e.id === area.id);
  const outer = relation.members
    .filter((m) => m.type === "way" && m.role !== "inner" && ways.has(m.ref))
    .map((m) => wayCoords(ways.get(m.ref), nodes));
  const rings = assembleRings(outer).map(round);
  return rings.length === 1
    ? { type: "Polygon", coordinates: rings }
    : { type: "MultiPolygon", coordinates: rings.map((ring) => [ring]) };
}

const features = [];
for (const area of AREAS) {
  const elements = await fetchFull(area.type, area.id);
  features.push({
    type: "Feature",
    properties: { name: area.name, kind: area.kind, source: `osm ${area.type} ${area.id}` },
    geometry: toGeometry(area, elements),
  });
  console.log(`> ${area.name}: ${features.at(-1).geometry.type}`);
  await sleep(1100); // cortesía con la API pública de OSM
}
for (const place of PLACES) {
  features.push({
    type: "Feature",
    properties: { name: place.name, kind: place.kind, source: place.source },
    geometry: { type: "Point", coordinates: [place.lon, place.lat] },
  });
}

mkdirSync(dirname(out), { recursive: true });
writeFileSync(
  out,
  JSON.stringify(
    {
      type: "FeatureCollection",
      attribution:
        "© colaboradores de OpenStreetMap (ODbL) — https://www.openstreetmap.org/copyright",
      generated: new Date().toISOString().slice(0, 10),
      features,
    },
    null,
    0,
  ),
);
console.log(`Capa escrita en ${out} (${features.length} elementos)`);
