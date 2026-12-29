import type {
  AnnotationInput,
  AnnotationPatch,
  AnnotationReplyView,
  AnnotationThreadView,
  AnnotationView,
  DocumentCategory,
  DocumentDetailResponse,
  DocumentListItem,
  DocumentListResponse,
  DocumentUploadResponse,
  DocumentVersionView,
  RenditionKind,
  RenditionsResponse,
} from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { projectKeys } from "../projects/api";
import { uploadWithProgress, type UploadProgress } from "./upload";

/*
 * Centro documental (contrato §Documentos): documentos → versiones (v1, v2…), versión vigente,
 * sha256 y anotaciones por versión y página. Los documentos nunca se borran: se archivan.
 * Tipos de shared/src/documents.ts.
 */

export type DocumentWithCurrent = DocumentListItem;
export type DocumentDetail = DocumentDetailResponse;
export type { AnnotationType, AnnotationVisibility } from "@cde/shared";
export type Annotation = AnnotationView;

export interface UploadDocumentInput {
  file: File;
  category: DocumentCategory;
  title: string;
  description?: string;
  visibleToOwner?: boolean;
  /** Someter a revisión al cargar (la API lo hace por defecto). */
  submit?: boolean;
  onProgress?: (progress: UploadProgress) => void;
  signal?: AbortSignal;
}

export interface AddVersionInput {
  file: File;
  submit?: boolean;
  onProgress?: (progress: UploadProgress) => void;
  signal?: AbortSignal;
}

export const documentKeys = {
  all: ["documents"] as const,
  byProject: (projectId: string) => [...projectKeys.detail(projectId), "documents"] as const,
  detail: (id: string) => ["documents", id] as const,
  annotations: (versionId: string) => ["document-versions", versionId, "annotations"] as const,
  /** Comentarios de todas las versiones del documento, con sus respuestas (0091). */
  threads: (documentId: string) => ["documents", documentId, "threads"] as const,
};

/** URL de visualización de una versión (inline; admite Range para PDF). */
export function versionFileUrl(versionId: string): string {
  return `/api/document-versions/${versionId}/file`;
}

/** Archivo que el servidor generó para ver la versión (DXF de un DWG; GLB y datos de un IFC). */
export function renditionUrl(versionId: string, kind: RenditionKind): string {
  return `/api/document-versions/${versionId}/renditions/${kind}`;
}

/**
 * Estado de la conversión para el visor. Mientras está pendiente se consulta cada 2 s; la
 * primera consulta también la pide si el servidor aún no la tenía.
 */
export function useRenditions(versionId: string, enabled = true) {
  return useQuery({
    queryKey: ["document-versions", versionId, "renditions"],
    queryFn: () => api.get<RenditionsResponse>(`/api/document-versions/${versionId}/renditions`),
    enabled,
    refetchInterval: (query) =>
      query.state.data?.renditions.some((r) => r.status === "pendiente") ? 2000 : false,
  });
}

/** URL de descarga (Content-Disposition: attachment). */
export function versionDownloadUrl(versionId: string): string {
  return `${versionFileUrl(versionId)}?download=1`;
}

/** Documentos del expediente (máximo de la API: 100 por página). */
export function useProjectDocuments(projectId: string) {
  return useQuery({
    queryKey: documentKeys.byProject(projectId),
    queryFn: () => api.get<DocumentListResponse>(`/api/projects/${projectId}/documents?limit=100`),
    select: (data) => data.documents,
    enabled: Boolean(projectId),
  });
}

export function useDocument(id: string | undefined) {
  return useQuery({
    queryKey: documentKeys.detail(id ?? ""),
    queryFn: () => api.get<DocumentDetail>(`/api/documents/${id}`),
    enabled: Boolean(id),
  });
}

export function useUploadDocument(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UploadDocumentInput) => {
      const form = new FormData();
      form.set("category", input.category);
      form.set("title", input.title);
      if (input.description) form.set("description", input.description);
      if (input.visibleToOwner !== undefined)
        form.set("visibleToOwner", String(input.visibleToOwner));
      if (input.submit !== undefined) form.set("submit", String(input.submit));
      form.set("file", input.file); // el archivo al final: el servidor lee los campos primero
      return uploadWithProgress<DocumentUploadResponse>(
        `/api/projects/${projectId}/documents`,
        form,
        input.onProgress,
        input.signal,
      );
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
  });
}

export function useAddVersion(documentId: string, projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AddVersionInput) => {
      const form = new FormData();
      if (input.submit !== undefined) form.set("submit", String(input.submit));
      form.set("file", input.file);
      return uploadWithProgress<DocumentUploadResponse>(
        `/api/documents/${documentId}/versions`,
        form,
        input.onProgress,
        input.signal,
      );
    },
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: documentKeys.detail(documentId) }),
        queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
      ]),
  });
}

export function useSubmitVersion(documentId: string, projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (versionId: string) =>
      api.post<{ version: DocumentVersionView }>(`/api/document-versions/${versionId}/submit`),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: documentKeys.detail(documentId) }),
        queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
      ]),
  });
}

export function useAnnotations(versionId: string | undefined) {
  return useQuery({
    queryKey: documentKeys.annotations(versionId ?? ""),
    queryFn: () =>
      api.get<{ annotations: Annotation[] }>(`/api/document-versions/${versionId}/annotations`),
    select: (data) => data.annotations,
    enabled: Boolean(versionId),
  });
}

/** Tras crear o cambiar un comentario: la lista de la versión y, si se da, la del documento. */
function useRefreshAnnotations(versionId: string, documentId?: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: documentKeys.annotations(versionId) }),
      documentId
        ? queryClient.invalidateQueries({ queryKey: documentKeys.threads(documentId) })
        : undefined,
    ]);
}

export function useCreateAnnotation(versionId: string, documentId?: string) {
  const refresh = useRefreshAnnotations(versionId, documentId);
  return useMutation({
    mutationFn: (input: AnnotationInput) =>
      api.post<{ annotation: Annotation }>(
        `/api/document-versions/${versionId}/annotations`,
        input,
      ),
    onSuccess: refresh,
  });
}

export function useUpdateAnnotation(versionId: string, documentId?: string) {
  const refresh = useRefreshAnnotations(versionId, documentId);
  return useMutation({
    mutationFn: ({ id, ...changes }: AnnotationPatch & { id: string }) =>
      api.patch<{ annotation: Annotation }>(`/api/annotations/${id}`, changes),
    onSuccess: refresh,
  });
}

/** Comentarios de todas las versiones de un documento, con sus respuestas (0091). */
export function useDocumentThreads(documentId: string | undefined) {
  return useQuery({
    queryKey: documentKeys.threads(documentId ?? ""),
    queryFn: () =>
      api.get<{ annotations: AnnotationThreadView[] }>(`/api/documents/${documentId}/annotations`),
    select: (data) => data.annotations,
    enabled: Boolean(documentId),
  });
}

/** Responder un comentario abierto (arquitecto, contratista y Costasur). */
export function useReplyAnnotation(documentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ annotationId, content }: { annotationId: string; content: string }) =>
      api.post<{ reply: AnnotationReplyView }>(`/api/annotations/${annotationId}/replies`, {
        content,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: documentKeys.threads(documentId) }),
  });
}
