// Edificaciones reales de Casa de Campo desde Google Open Buildings v3 (CC BY 4.0 / ODbL).
//
// Uso: node scripts/geo/fetch-open-buildings.mjs
// Lee por streaming las celdas S2 de nivel 6 que cubren Casa de Campo (8ea9: 20 MB, 8eaf:
// 205 MB) y guarda solo los edificios dentro del recuadro, como centroides:
//   db/seed/data/casa-de-campo-edificaciones.csv   (lat, lon, area_m2, confidence)
// Lo usa db/scripts/generate-casa-de-campo.mjs para poner cada propiedad sobre una vivienda
// real. Atribución: «Google Open Buildings» (https://sites.research.google/open-buildings/).
import { createWriteStream, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { createGunzip } from "node:zlib";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = join(ROOT, "db", "seed", "data", "casa-de-campo-edificaciones.csv");
const BASE =
  "https://storage.googleapis.com/open-buildings-data/v3/polygons_s2_level_6_gzip_no_header/";
const CELLS = ["8ea9", "8eaf"];
const LAT = [18.39, 18.445];
const LON = [-68.965, -68.875];

mkdirSync(dirname(OUT), { recursive: true });
const out = createWriteStream(OUT);
out.write("lat,lon,area_m2,confidence\n");
let kept = 0;
for (const cell of CELLS) {
  const response = await fetch(`${BASE}${cell}_buildings.csv.gz`);
  if (!response.ok || !response.body) throw new Error(`${cell}: HTTP ${response.status}`);
  const lines = createInterface({
    input: Readable.fromWeb(response.body).pipe(createGunzip()),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    // latitude, longitude, area_in_meters, confidence, "POLYGON(...)", full_plus_code
    const [lat, lon, area, confidence] = line.split(",", 4).map(Number);
    if (lat >= LAT[0] && lat <= LAT[1] && lon >= LON[0] && lon <= LON[1]) {
      out.write(
        `${lat.toFixed(6)},${lon.toFixed(6)},${area.toFixed(1)},${confidence.toFixed(3)}\n`,
      );
      kept += 1;
    }
  }
  console.log(`${cell}: ${kept} edificaciones acumuladas`);
}
out.end();
console.log(`Guardado ${OUT}`);
