/** Cliente HTTP de la API del CDE. Todas las llamadas pasan por aquí (cookie de sesión incluida). */

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /**
   * La ruta aún no existe en esta API (404 genérico de Fastify, no un `CDE04` de la BD).
   * Durante la Ola 1 los endpoints se construyen en paralelo: la UI lo muestra como «en preparación».
   */
  get isMissingEndpoint() {
    return this.status === 404 && this.message === "Not Found";
  }
}

export function isMissingEndpoint(error: unknown): boolean {
  return error instanceof ApiError && error.isMissingEndpoint;
}

export function errorMessage(error: unknown, fallback = "Ocurrió un error inesperado."): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

type Body = object | FormData | undefined;

async function request<T>(method: string, path: string, body?: Body): Promise<T> {
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body === undefined || isForm ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "No hay conexión con la API del CDE.");
  }

  const payload = response.headers.get("content-type")?.includes("application/json")
    ? await response.json()
    : null;

  if (!response.ok) {
    const message =
      payload?.error ??
      (response.status >= 500 ? "El servidor no respondió." : `Error ${response.status}`);
    throw new ApiError(response.status, message, payload?.details);
  }
  return payload as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: Body) => request<T>("POST", path, body ?? {}),
  patch: <T>(path: string, body?: Body) => request<T>("PATCH", path, body ?? {}),
  put: <T>(path: string, body?: Body) => request<T>("PUT", path, body ?? {}),
  /** Subida multipart (documentos y versiones). */
  upload: <T>(path: string, form: FormData) => request<T>("POST", path, form),
};

/** Construye una query string sin claves vacías: qs({ phase: "obra_activa", limit: 20 }). */
export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}
