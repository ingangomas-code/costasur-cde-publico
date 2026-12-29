import { createReadStream } from "node:fs";
import { mkdir, rename, rm, rmdir, stat } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, join, resolve, sep } from "node:path";
import type { Readable } from "node:stream";

/** Rango de bytes inclusivo (como en la cabecera HTTP `Range`). */
export interface ByteRange {
  start: number;
  end: number;
}

/**
 * Adaptador de almacenamiento de documentos. La API solo conoce esta interfaz;
 * cambiar el disco local por un almacén de objetos no toca las rutas.
 *
 * Las claves tienen siempre la forma `<project_id>/<document_id>/<version_id>_<nombre-saneado>`
 * y las genera la API: nunca se derivan de lo que envía el cliente.
 */
export interface StorageAdapter {
  /** Ruta local de un temporal nuevo donde recibir la subida (mismo volumen que el destino). */
  tempPath(): Promise<string>;
  /** Mueve atómicamente el temporal a su clave definitiva. */
  put(key: string, tempFile: string): Promise<void>;
  /** Tamaño del objeto o null si no existe. */
  stat(key: string): Promise<{ size: number } | null>;
  /** Flujo de lectura del objeto, completo o del rango indicado. */
  stream(key: string, range?: ByteRange): Readable;
  /** Elimina un objeto (solo para limpiar subidas que la BD rechazó). Idempotente. */
  remove(key: string): Promise<void>;
  /** Descarta un temporal que no llegó a moverse. Idempotente. */
  discardTemp(tempFile: string): Promise<void>;
  /** Ruta local de lectura de un objeto (los conversores de CAD y BIM leen archivos). */
  localPath(key: string): string;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const KEY_PATTERN = new RegExp(`^${UUID}/${UUID}/${UUID}_[A-Za-z0-9._-]{1,160}$`);

/** Valida la forma de una clave: impide rutas relativas o fuera del almacén. */
export function assertStorageKey(key: string): void {
  if (!KEY_PATTERN.test(key) || key.includes("..")) {
    throw new Error("Clave de almacenamiento inválida");
  }
}

/** Implementación en disco bajo un directorio raíz (CDE_STORAGE_DIR). */
export class DiskStorage implements StorageAdapter {
  readonly root: string;
  private readonly tmpDir: string;

  constructor(root: string) {
    this.root = resolve(root);
    this.tmpDir = join(this.root, ".tmp");
  }

  private pathFor(key: string): string {
    assertStorageKey(key);
    const full = resolve(this.root, ...key.split("/"));
    if (!full.startsWith(this.root + sep)) throw new Error("Clave fuera del almacén");
    return full;
  }

  private assertTemp(tempFile: string): string {
    const full = resolve(tempFile);
    if (dirname(full) !== this.tmpDir) throw new Error("Temporal fuera del almacén");
    return full;
  }

  async tempPath(): Promise<string> {
    await mkdir(this.tmpDir, { recursive: true });
    return join(this.tmpDir, `${randomUUID()}.part`);
  }

  async put(key: string, tempFile: string): Promise<void> {
    const target = this.pathFor(key);
    await mkdir(dirname(target), { recursive: true });
    // rename en el mismo volumen es atómico: o el archivo está completo en destino o no está.
    await rename(this.assertTemp(tempFile), target);
  }

  async stat(key: string): Promise<{ size: number } | null> {
    try {
      const info = await stat(this.pathFor(key));
      return info.isFile() ? { size: info.size } : null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  stream(key: string, range?: ByteRange): Readable {
    const path = this.pathFor(key);
    return range
      ? createReadStream(path, { start: range.start, end: range.end })
      : createReadStream(path);
  }

  async remove(key: string): Promise<void> {
    const path = this.pathFor(key);
    await rm(path, { force: true });
    // Carpetas <project>/<document> que hayan quedado vacías (solo si lo están).
    const documentDir = dirname(path);
    for (const dir of [documentDir, dirname(documentDir)]) {
      try {
        await rmdir(dir);
      } catch {
        break;
      }
    }
  }

  async discardTemp(tempFile: string): Promise<void> {
    await rm(this.assertTemp(tempFile), { force: true });
  }

  localPath(key: string): string {
    return this.pathFor(key);
  }
}
