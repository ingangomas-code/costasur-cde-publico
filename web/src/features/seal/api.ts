import type { SealVerification } from "@cde/shared";
import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "../../lib/api";

export const sealedUrl = (versionId: string) => `/api/document-versions/${versionId}/sellado`;

/** Verificación pública del QR (U7): no necesita sesión. */
export function useSealVerification(token: string) {
  return useQuery({
    queryKey: ["verificar", token],
    queryFn: () => api.get<SealVerification>(`/api/verificar/${encodeURIComponent(token)}`),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });
}

/**
 * Descarga el plano sellado. Se pide con fetch (no con un enlace) para mostrar el motivo si el
 * servidor no puede sellarlo (PDF protegido, archivo alterado…), en vez de una página de error.
 */
export async function downloadSealed(versionId: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(sealedUrl(versionId), { credentials: "same-origin" });
  } catch {
    throw new ApiError(0, "No hay conexión con la API del CDE.");
  }
  if (!response.ok) {
    const payload = response.headers.get("content-type")?.includes("application/json")
      ? ((await response.json()) as { error?: string })
      : null;
    throw new ApiError(response.status, payload?.error ?? `Error ${response.status}`);
  }
  const disposition = response.headers.get("content-disposition") ?? "";
  const name =
    /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1] ??
    /filename="?([^";]+)"?/i.exec(disposition)?.[1] ??
    "plano_sellado.pdf";
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = decodeURIComponent(name);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
