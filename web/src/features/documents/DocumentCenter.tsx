import { DOCUMENT_CATEGORIES, type DocumentCategory } from "@cde/shared";
import { useMemo, useRef, useState } from "react";
import { isMissingEndpoint } from "../../lib/api";
import { useSession } from "../../lib/session";
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  Icon,
  SkeletonText,
  useToast,
} from "../../ui";
import { useProjectDocuments } from "./api";
import type { DocumentCenterProps } from "./components";
import { DocumentRow } from "./DocumentRow";
import { DocumentViewer } from "./DocumentViewer";
import { filterDocuments, uploadedToast } from "./logic";
import { UploadDialog } from "./UploadDialog";

interface ViewerTarget {
  documentId: string;
  versionId?: string;
  title: string;
}

/** Lista de documentos del expediente con versión vigente, historial, carga y revisión. */
export function DocumentCenter({
  projectId,
  categories,
  canUpload = false,
  reviewStage,
  title = "Documentos del expediente",
  onOpenCurrent,
}: DocumentCenterProps) {
  const documents = useProjectDocuments(projectId);
  const { roleKeys } = useSession();
  const toast = useToast();
  const [showArchived, setShowArchived] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [viewer, setViewer] = useState<ViewerTarget | null>(null);
  const viewerRef = useRef<HTMLDivElement>(null);

  // El propietario no anota (la BD solo deja a miembros internos); el resto lo intenta y la BD decide.
  const canAnnotate = roleKeys.some((role) => role !== "propietario");
  const visible = useMemo(
    () => filterDocuments(documents.data ?? [], { categories, showArchived }),
    [documents.data, categories, showArchived],
  );
  const archivedCount = (documents.data ?? []).filter(
    (doc) => doc.cde_state === "archive" && (!categories || categories.includes(doc.category)),
  ).length;
  const uploadCategories: DocumentCategory[] = categories ?? [...DOCUMENT_CATEGORIES];

  function openViewer(target: ViewerTarget) {
    setViewer(target);
    requestAnimationFrame(() =>
      viewerRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }),
    );
  }

  return (
    <Card padding="none" className="overflow-hidden">
      <div className="border-b border-line px-5 py-4">
        <CardHeader
          title={title}
          description={
            documents.data
              ? `${visible.length} ${visible.length === 1 ? "documento" : "documentos"} · versión vigente e historial`
              : "Versión vigente, historial y revisión"
          }
          actions={
            canUpload ? (
              <Button size="sm" icon="upload_file" onClick={() => setUploadOpen(true)}>
                Cargar documento
              </Button>
            ) : undefined
          }
        />
      </div>

      {viewer && (
        <div ref={viewerRef} className="border-b border-line bg-canvas-sunken p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-ink-soft">
              <Icon name="visibility" size={18} className="mr-1 align-[-4px] text-accent" />
              {viewer.title}
            </p>
            <Button size="sm" variant="ghost" icon="close" onClick={() => setViewer(null)}>
              Cerrar visor
            </Button>
          </div>
          <DocumentViewer
            key={`${viewer.documentId}:${viewer.versionId ?? "vigente"}`}
            documentId={viewer.documentId}
            versionId={viewer.versionId}
            canAnnotate={canAnnotate}
          />
        </div>
      )}

      <div className="p-2 sm:p-3">
        {documents.isPending ? (
          <div className="p-4">
            <SkeletonText lines={4} />
          </div>
        ) : documents.isError ? (
          isMissingEndpoint(documents.error) ? (
            <EmptyState compact icon="construction" title="Servicio en preparación" />
          ) : (
            <ErrorState compact error={documents.error} onRetry={() => documents.refetch()} />
          )
        ) : visible.length === 0 ? (
          <EmptyState
            compact
            icon="folder_open"
            title="Sin documentos"
            description={
              canUpload
                ? "Carga el primer documento del expediente."
                : "Aún no hay documentos visibles para tu usuario en esta sección."
            }
          />
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {visible.map((doc) => (
              <DocumentRow
                key={doc.id}
                document={doc}
                projectId={projectId}
                canUpload={canUpload}
                reviewStage={reviewStage}
                onOpen={(versionId) => {
                  const current = !versionId || versionId === doc.current_version_id;
                  if (current && onOpenCurrent?.(doc.id)) {
                    if (viewer?.documentId === doc.id) setViewer(null);
                    return;
                  }
                  openViewer({ documentId: doc.id, versionId, title: doc.title });
                }}
              />
            ))}
          </ul>
        )}

        {archivedCount > 0 && (
          <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-small text-muted">
            <input
              type="checkbox"
              className="size-4 accent-[var(--color-brand)]"
              checked={showArchived}
              onChange={(event) => setShowArchived(event.target.checked)}
            />
            Mostrar archivados ({archivedCount})
          </label>
        )}
      </div>

      <UploadDialog
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        projectId={projectId}
        target={{ kind: "new", categories: uploadCategories }}
        onUploaded={(result) => toast.show(uploadedToast(result))}
      />
    </Card>
  );
}
