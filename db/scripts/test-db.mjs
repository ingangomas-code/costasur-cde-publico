// Ejecuta las pruebas de la BD (db/tests/*.test.mjs).
//
// Cada archivo abre su propia transacción. Los que modifican el MISMO expediente del seed
// (CDE-DEMO-002) en paralelo pueden bloquearse entre sí (deadlock, 40P01) según el orden en
// que les llegue el turno. Esos archivos van en serie; el resto, en paralelo como siempre.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { dbDir } from "./lib.mjs";

/** Archivos que comparten expedientes del seed y se ejecutan uno detrás de otro. */
const SERIAL = [
  "functions.test.mjs",
  "functions.ajustes.test.mjs",
  "vigencia.test.mjs",
  "modificaciones.test.mjs",
  "cierre.test.mjs",
  "correcciones-qa.test.mjs",
  "avisos.test.mjs",
  "una-obra-nueva.test.mjs",
  "solicitudes.test.mjs",
  "encargos.test.mjs",
  "espacios.test.mjs",
];

const dir = join(dbDir, "tests");
const all = readdirSync(dir).filter((name) => name.endsWith(".test.mjs"));
const serial = all.filter((name) => SERIAL.includes(name)).map((name) => join(dir, name));
const parallel = all.filter((name) => !SERIAL.includes(name)).map((name) => join(dir, name));

function run(args) {
  const result = spawnSync(process.execPath, ["--test", ...args], { stdio: "inherit" });
  return result.status ?? 1;
}

const serialStatus = serial.length ? run(["--test-concurrency=1", ...serial]) : 0;
const parallelStatus = run(parallel);
process.exit(serialStatus || parallelStatus);
