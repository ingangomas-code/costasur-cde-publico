import { lazy, Suspense, useState } from "react";
import {
  buttonClasses,
  EmptyState,
  ErrorState,
  Icon,
  Select,
  Skeleton,
  StatusBadge,
} from "../../ui";
import { ReviewIndicators } from "../architect/ReviewIndicators";
import { SealedDownloadButton } from "../seal/SealedDownloadButton";
import { useDocument, versionDownloadUrl, versionFileUrl } from "./api";
import type { DocumentViewerProps } from "./components";
import { CATEGORY_LABELS } from "./labels";
import { ConvertedViewer } from "./ConvertedViewer";
import { ViewerLoading } from "./ViewerLoading";
import {
  formatBytes,
  permissionAwareMessage,
  sortVersions,
  VERSION_OUTCOME,
  versionLabel,
  versionOutcome,
  viewerKind,
} from "./logic";

// Visores pesados bajo demanda: pdf.js y dxf-viewer (three.js) nunca entran en el bundle inicial.
const PdfViewer = lazy(() => import("./pdf/PdfViewer"));
const DxfViewer = lazy(() => import("./cad/DxfViewer"));

/**
 * Visor PDF con anotaciones por página, planos DWG/DXF con capas y medición, modelos IFC en
 * 3D (ADR 0014) y descarga del resto.
 */
export function DocumentViewer({
  documentId,
  versionId,
  canAnnotate = false,
  reviews,
}: DocumentViewerProps) {
  const detail = useDocument(documentId);
  const [selectedId, setSelectedId] = useState<string | undefined>(versionId);

  if (detail.isPending) return <Skeleton className="h-[420px] w-full rounded-panel" />;
  if (detail.isError) {
    return (
      <ErrorState
        compact
        title="No fue posible abrir el documento"
        error={
          new Error(permissionAwareMessage(detail.error, "No fue posible abrir el documento."))
        }
        onRetry={() => detail.refetch()}
      />
    );
  }

  const { document } = detail.data;
  const versions = sortVersions(detail.data.versions);
  const version =
    versions.find((item) => item.id === (selectedId ?? document.current_version_id)) ?? versions[0];

  if (!version) {
    return (
      <EmptyState
        compact
        icon="draft"
        title={document.title}
        description="El documento aún no tiene versiones."
      />
    );
  }

  const kind = viewerKind(version);
  const isCurrent = version.id === document.current_version_id;
  const outcome = VERSION_OUTCOME[versionOutcome(version, isCurrent)];

  return (
    <section className="flex flex-col gap-4" aria-label={`Visor: ${document.title}`}>
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <p className="text-caption text-muted">
            Visor documental · {CATEGORY_LABELS[document.category]}
          </p>
          <h2 className="mt-1 text-xl font-semibold break-words text-ink">{document.title}</h2>
          <p className="mt-1 text-sm text-muted">
            {versionLabel(version)} · {version.original_filename} ·{" "}
            {formatBytes(version.file_size_bytes)}
            {!isCurrent && " · versión anterior (solo consulta)"}
          </p>
          {isCurrent ? (
            <ReviewIndicators
              className="mt-2"
              document={{ ...document, current_version: version }}
              reviews={reviews}
            />
          ) : (
            <div className="mt-2 flex flex-wrap gap-1.5">
              <StatusBadge
                size="sm"
                tone={outcome.tone}
                icon={outcome.icon}
                label={outcome.label}
              />
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {versions.length > 1 && (
            <label className="flex flex-col gap-1 text-small text-muted">
              Versión
              <Select
                aria-label="Versión del documento"
                value={version.id}
                onChange={(event) => setSelectedId(event.target.value)}
                options={versions.map((item) => ({
                  value: item.id,
                  label: `${versionLabel(item)}${item.id === document.current_version_id ? " (vigente)" : ""}`,
                }))}
              />
            </label>
          )}
          <a
            href={versionDownloadUrl(version.id)}
            download
            className={buttonClasses({ variant: "secondary" })}
          >
            <Icon name="download" size={18} />
            <span>Descargar</span>
          </a>
          {detail.data.sealable && isCurrent && <SealedDownloadButton versionId={version.id} />}
        </div>
      </header>

      <Suspense fallback={<ViewerLoading label="Preparando visor…" />}>
        {kind === "pdf" && (
          <PdfViewer
            key={version.id}
            versionId={version.id}
            url={versionFileUrl(version.id)}
            canAnnotate={canAnnotate && isCurrent}
          />
        )}
        {kind === "dxf" && <DxfViewer key={version.id} url={versionFileUrl(version.id)} />}
        {(kind === "dwg" || kind === "ifc") && (
          <ConvertedViewer key={version.id} versionId={version.id} format={kind} />
        )}
      </Suspense>

      {kind === "image" && (
        <div
          tabIndex={0}
          role="group"
          aria-label="Imagen (desplázate con las flechas)"
          className="overflow-auto rounded-panel border border-line bg-canvas-sunken p-4 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none"
        >
          <img
            src={versionFileUrl(version.id)}
            alt={`${document.title} (${versionLabel(version)})`}
            className="mx-auto max-h-[75dvh] rounded-lg"
          />
        </div>
      )}
      {(kind === "docx" || kind === "other") && (
        <EmptyState
          icon="article"
          title={kind === "docx" ? "Documento Word" : "Archivo"}
          description="Este formato no tiene vista previa en el navegador. Descárgalo para consultarlo."
          action={
            <a href={versionDownloadUrl(version.id)} download className={buttonClasses({})}>
              <Icon name="download" size={18} />
              <span>Descargar {versionLabel(version)}</span>
            </a>
          }
        />
      )}
    </section>
  );
}
