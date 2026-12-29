/*
 * Conversores del visor de planos y modelos (ADR 0014). Programas externos, libres, que se
 * ejecutan como procesos aparte (así su licencia no se mezcla con la del CDE):
 *   - DWG → DXF con dwg2dxf de LibreDWG (GPL).
 *   - IFC → GLB + datos de elementos con IfcOpenShell (LGPL), vía api/tools/ifc_convert.py.
 * Sin la herramienta, la conversión queda «no disponible» (el archivo se descarga igual).
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "../config.js";

/** La herramienta no está instalada o configurada en este servidor. */
export class ConverterUnavailable extends Error {}

export interface ConvertResult {
  meta: Record<string, unknown>;
}

export interface Converters {
  dwgToDxf(input: string, output: string): Promise<ConvertResult>;
  ifcToModel(input: string, glb: string, data: string): Promise<ConvertResult>;
}

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const IFC_SCRIPT = fileURLToPath(new URL("../../tools/ifc_convert.py", import.meta.url));

function toolPath(value: string): string {
  return isAbsolute(value) ? value : resolve(repoRoot, value);
}

interface RunOutput {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Ejecuta un programa sin shell (argumentos separados) con tiempo máximo. */
function run(command: string, args: string[], timeoutS = config.CDE_CONVERT_TIMEOUT_S) {
  return new Promise<RunOutput>((resolveRun, reject) => {
    const child = spawn(command, args, { windowsHide: true, shell: false });
    let stdout = "";
    let stderr = "";
    const keep = (text: string, chunk: Buffer) => (text + chunk.toString("utf8")).slice(-20_000);
    child.stdout.on("data", (chunk: Buffer) => (stdout = keep(stdout, chunk)));
    child.stderr.on("data", (chunk: Buffer) => (stderr = keep(stderr, chunk)));
    const timer = setTimeout(() => child.kill(), timeoutS * 1000);
    child.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(
        error.code === "ENOENT"
          ? new ConverterUnavailable(`No se encontró ${command} en el servidor`)
          : error,
      );
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolveRun({ code, stdout, stderr });
    });
  });
}

async function nonEmpty(path: string): Promise<boolean> {
  try {
    return (await stat(path)).size > 0;
  } catch {
    return false;
  }
}

/** Última línea de stderr con contenido: lo que se guarda como motivo del fallo. */
function lastLine(text: string): string {
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  return (lines.at(-1) ?? "").slice(0, 300);
}

export const realConverters: Converters = {
  async dwgToDxf(input, output) {
    if (!config.CDE_DWG2DXF) {
      throw new ConverterUnavailable("El servidor no tiene configurado el conversor de DWG");
    }
    const tool = toolPath(config.CDE_DWG2DXF);
    if (!existsSync(tool)) {
      throw new ConverterUnavailable("El servidor no tiene instalado el conversor de DWG");
    }
    const started = Date.now();
    // -y: sobrescribe; LibreDWG anota avisos de objetos internos pero conserva la geometría.
    const result = await run(tool, ["-y", "-o", output, input]);
    if (!(await nonEmpty(output))) {
      throw new Error(
        `No fue posible convertir el DWG (${lastLine(result.stderr) || result.code})`,
      );
    }
    return {
      meta: {
        converter: "LibreDWG",
        seconds: Math.round((Date.now() - started) / 100) / 10,
        warnings: (result.stderr.match(/ERROR|Warning/g) ?? []).length,
      },
    };
  },

  async ifcToModel(input, glb, data) {
    const result = await run(config.CDE_PYTHON, [IFC_SCRIPT, input, glb, data]);
    if (/No module named 'ifcopenshell'/.test(result.stderr)) {
      throw new ConverterUnavailable("El servidor no tiene IfcOpenShell para convertir IFC");
    }
    if (result.code !== 0 || !(await nonEmpty(glb)) || !(await nonEmpty(data))) {
      throw new Error(
        `No fue posible convertir el IFC (${lastLine(result.stderr) || result.code})`,
      );
    }
    try {
      return { meta: JSON.parse(lastLine(result.stdout) || "{}") as Record<string, unknown> };
    } catch {
      return { meta: {} };
    }
  },
};
