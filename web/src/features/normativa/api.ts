import type { NormDocumentsResponse, NormSearchResponse } from "@cde/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";

/** Base de conocimiento normativa (ADR 0008): documentos y búsqueda con cita. */
export function useNormDocuments() {
  return useQuery({
    queryKey: ["kb", "documentos"],
    queryFn: () => api.get<NormDocumentsResponse>("/api/kb/documentos"),
    select: (data) => data.documents,
    staleTime: 60 * 60 * 1000,
  });
}

export function useNormSearch(query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: ["kb", "buscar", q],
    queryFn: () => api.get<NormSearchResponse>(`/api/kb/buscar?q=${encodeURIComponent(q)}`),
    select: (data) => data.hits,
    enabled: q.length >= 2,
  });
}

/** El PDF se abre en otra pestaña; la cookie de sesión viaja con el enlace. */
export const normDocumentUrl = (code: string) =>
  `/api/kb/documentos/${encodeURIComponent(code)}/archivo`;

/** Parte el extracto de ts_headline («término») en trozos normales y resaltados. */
export function excerptParts(excerpt: string): { text: string; mark: boolean }[] {
  return excerpt
    .split(/(«[^»]*»)/)
    .filter(Boolean)
    .map((part) =>
      part.startsWith("«") && part.endsWith("»")
        ? { text: part.slice(1, -1), mark: true }
        : { text: part, mark: false },
    );
}
