import { ApiError } from "../../lib/api";

/** Progreso de una subida: bytes enviados y total (0–1 en `fraction`). */
export interface UploadProgress {
  loaded: number;
  total: number;
  fraction: number;
}

/**
 * Subida multipart con progreso. `fetch` no informa del progreso de envío, así que se usa
 * XMLHttpRequest con la misma cookie de sesión y los mismos errores (`ApiError`) que `lib/api`.
 */
export function uploadWithProgress<T>(
  path: string,
  form: FormData,
  onProgress?: (progress: UploadProgress) => void,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", path);
    xhr.withCredentials = true;
    xhr.responseType = "text";

    xhr.upload.onprogress = (event) => {
      if (!onProgress || !event.lengthComputable) return;
      onProgress({
        loaded: event.loaded,
        total: event.total,
        fraction: event.total ? event.loaded / event.total : 0,
      });
    };
    xhr.onerror = () => reject(new ApiError(0, "No hay conexión con la API del CDE."));
    xhr.onabort = () => reject(new ApiError(0, "Subida cancelada."));
    xhr.onload = () => {
      const payload = parseJson(xhr);
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(payload as T);
        return;
      }
      const message =
        payload?.error ?? (xhr.status >= 500 ? "El servidor no respondió." : `Error ${xhr.status}`);
      reject(new ApiError(xhr.status, message, payload?.details));
    };

    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}

function parseJson(xhr: XMLHttpRequest): { error?: string; details?: unknown } | null {
  const type = xhr.getResponseHeader("content-type") ?? "";
  if (!type.includes("application/json") || !xhr.responseText) return null;
  try {
    return JSON.parse(xhr.responseText);
  } catch {
    return null;
  }
}
