import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { FastifyRequest } from "fastify";
import { HttpError } from "../lib/request.js";
import type { StorageAdapter } from "./adapter.js";
import { acceptedType, SNIFF_BYTES } from "./filetype.js";
import { originalName } from "./names.js";

/** Archivo recibido en un temporal, ya validado (tipo por contenido, tamaño y sha256). */
export interface ReceivedFile {
  tempPath: string;
  originalFilename: string;
  mimeType: string;
  size: number;
  sha256: string;
}

export interface ReceivedMultipart {
  fields: Record<string, string>;
  file: ReceivedFile | null;
}

/** Escribe el flujo en un temporal calculando sha256, tamaño y los primeros bytes. */
async function writeToTemp(source: Readable, tempPath: string) {
  const hash = createHash("sha256");
  const chunks: Buffer[] = [];
  let captured = 0;
  let size = 0;

  const inspect = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk);
      size += chunk.length;
      if (captured < SNIFF_BYTES) {
        const slice = chunk.subarray(0, SNIFF_BYTES - captured);
        chunks.push(slice);
        captured += slice.length;
      }
      callback(null, chunk);
    },
  });

  await pipeline(source, inspect, createWriteStream(tempPath, { flags: "wx" }));
  return { size, sha256: hash.digest("hex"), head: Buffer.concat(chunks) };
}

function isTooLarge(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === "FST_REQ_FILE_TOO_LARGE" || code === "FST_FILES_LIMIT";
}

/**
 * Lee un `multipart/form-data` con un único archivo (`file`) y campos de texto.
 * El archivo va directo a un temporal del almacén; si algo falla (tamaño, tipo,
 * segundo archivo...) el temporal se borra antes de propagar el error.
 */
export async function receiveMultipart(
  request: FastifyRequest,
  storage: StorageAdapter,
  maxBytes: number,
): Promise<ReceivedMultipart> {
  if (!request.isMultipart()) throw new HttpError(400, "Se esperaba multipart/form-data");

  const fields: Record<string, string> = {};
  let file: ReceivedFile | null = null;
  let pendingTemp: string | null = null;

  try {
    for await (const part of request.parts({ limits: { fileSize: maxBytes, files: 1 } })) {
      if (part.type === "file") {
        if (part.fieldname !== "file" || file) {
          part.file.resume();
          throw new HttpError(400, "Solo se admite un archivo en el campo «file»");
        }
        pendingTemp = await storage.tempPath();
        const written = await writeToTemp(part.file, pendingTemp);
        if (part.file.truncated) throw new HttpError(413, "El archivo supera el tamaño máximo");
        if (written.size === 0) throw new HttpError(400, "El archivo está vacío");

        const name = originalName(part.filename ?? "");
        const type = acceptedType(written.head, name);
        if (!type) {
          throw new HttpError(
            415,
            "Tipo de archivo no permitido: se aceptan PDF, PNG, JPG, DOCX, DWG y DXF, y la extensión debe coincidir con el contenido",
          );
        }
        file = {
          tempPath: pendingTemp,
          originalFilename: name,
          mimeType: type.mime,
          size: written.size,
          sha256: written.sha256,
        };
      } else {
        fields[part.fieldname] = String(part.value ?? "");
      }
    }
  } catch (error) {
    if (pendingTemp) await storage.discardTemp(pendingTemp).catch(() => undefined);
    if (isTooLarge(error)) {
      throw new HttpError(
        413,
        `El archivo supera el tamaño máximo (${Math.round(maxBytes / 1048576)} MB)`,
      );
    }
    throw error;
  }

  return { fields, file };
}

/**
 * Ejecuta `register` (la transacción de BD) entregándole `place(key)`, que mueve el
 * temporal a su clave definitiva. Si algo falla después —la función SQL o el COMMIT—,
 * el archivo se borra; si falla antes de moverlo, se borra el temporal. Sin huérfanos.
 */
export async function commitUpload<T>(
  storage: StorageAdapter,
  file: ReceivedFile,
  register: (place: (key: string) => Promise<void>) => Promise<T>,
): Promise<T> {
  let placedKey: string | null = null;
  const place = async (key: string) => {
    await storage.put(key, file.tempPath);
    placedKey = key;
  };
  try {
    return await register(place);
  } catch (error) {
    if (placedKey) await storage.remove(placedKey).catch(() => undefined);
    else await storage.discardTemp(file.tempPath).catch(() => undefined);
    throw error;
  }
}

/** Descarta el temporal de una subida que no llegará a registrarse. */
export async function discardUpload(storage: StorageAdapter, file: ReceivedFile | null) {
  if (file) await storage.discardTemp(file.tempPath).catch(() => undefined);
}
