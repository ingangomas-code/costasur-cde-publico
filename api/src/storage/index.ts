import { isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "../config.js";
import { DiskStorage, type StorageAdapter } from "./adapter.js";

export * from "./adapter.js";
export * from "./filetype.js";
export * from "./names.js";
export * from "./range.js";
export * from "./upload.js";

// Las rutas relativas de CDE_STORAGE_DIR se resuelven desde la raíz del repo (donde vive .env),
// no desde el directorio de trabajo: `npm run dev -w api` y las pruebas usan el mismo almacén.
const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const root = isAbsolute(config.CDE_STORAGE_DIR)
  ? config.CDE_STORAGE_DIR
  : resolve(repoRoot, config.CDE_STORAGE_DIR);

export const storage: StorageAdapter = new DiskStorage(root);
export const storageRoot = root;
export const maxUploadBytes = Math.round(config.CDE_MAX_UPLOAD_MB * 1024 * 1024);
