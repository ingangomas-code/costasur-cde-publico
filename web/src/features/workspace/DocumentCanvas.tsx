import type { DocumentVersionView } from "@cde/shared";
import { lazy, Suspense, type ReactNode } from "react";
import { cn, EmptyState, ErrorState, Icon, Skeleton } from "../../ui";
import {
  useDocument,
  useDocumentThreads,
  versionDownloadUrl,
  versionFileUrl,
} from "../documents/api";
import { ConvertedViewer } from "../documents/ConvertedViewer";
import { permissionAwareMessage, sortVersions, versionLabel, viewerKind } from "../documents/logic";
import type { SheetContext } from "../documents/pdf/PdfViewer";
import { ViewerLoading } from "../documents/ViewerLoading";
import { CommentComposer } from "./CommentComposer";
import { CommentThreads } from "./CommentThreads";
import { useWorkspaceMode } from "./mode";
import { VersionStrip } from "./VersionStrip";

// Visores pesados bajo demanda (pdf.js y three.js fuera del bundle inicial).
const PdfViewer = lazy(() => import("../documents/pdf/PdfViewer"));
const DxfViewer = lazy(() => import("../documents/cad/DxfViewer"));

type Detail = NonNullable<ReturnType<typeof useDocument>["data"]>;

export type OpenVersion =
  | { state: "waiting"; view: ReactNode }
  | {
      state: "ready";
      document: Detail["document"];
      version: DocumentVersionView;
      /** Todas las versiones, de la más antigua a la más reciente. */
      versions: DocumentVersionView[];
      isCurrent: boolean;
      sealable: boolean;
    };

/** Documento y versión que se ven (la vigente si no se eligió otra), o qué mostrar mientras. */
export function useOpenVersion(documentId: string, versionId: string | null): OpenVersion {
  const detail = useDocument(documentId);
  if (detail.isPending) {
    return { state: "waiting", view: <Skeleton className="m-4 h-[420px] rounded-panel" /> };
  }
  if (detail.isError) {
    return {
      state: "waiting",
      view: (
        <ErrorState
          compact
          title="No fue posible abrir el documento"
          error={
            new Error(permissionAwareMessage(detail.error, "No fue posible abrir el documento."))
          }
          onRetry={() => void detail.refetch()}
        />
      ),
    };
  }
  const { document } = detail.data;
  const versions = sortVersions(detail.data.versions);
  const version =
    versions.find((item) => item.id === (versionId ?? document.current_version_id)) ?? versions[0];
  if (!version) return { state: "waiting", view: null };
  return {
    state: "ready",
    document,
    version,
    versions: [...versions].sort((a, b) => a.version_number - b.version_number),
    isCurrent: version.id === document.current_version_id,
    sealable: detail.data.sealable,
  };
}

/** Flecha de descarga sobre el propio documento: aparece al pasar el puntero (siempre en táctil). */
export function DownloadOnDocument({
  versionId,
  className,
}: {
  versionId: string;
  className?: string;
}) {
  return (
    <a
      href={versionDownloadUrl(versionId)}
      download
      aria-label="Descargar"
      data-tip="Descargar"
      className={cn(
        "absolute z-10 grid h-9 w-9 place-items-center rounded-full bg-surface text-ink shadow-e2 transition-opacity",
        "opacity-0 group-hover/doc:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
        className,
      )}
    >
      <Icon name="download" size={18} />
    </a>
  );
}

/**
 * Lienzo del visor: el documento según su formato (PDF, DWG/DXF, IFC, imagen), con la descarga
 * sobre el propio documento. Lo usan Planos y Documentación.
 *
 * [0091] Con `onVersion`, debajo del documento van sus versiones (la vigente en verde) y, en los
 * PDF, sus comentarios plegados; la esquina de la lámina dice qué versión se ve. Quien revisa
 * escribe y marca desde `asideTarget` (la columna derecha).
 */
export function DocumentCanvas({
  document,
  version,
  versions = [],
  canAnnotate,
  asideTarget,
  note,
  onVersion,
  addVersion,
  onCompose,
  kind: label = "plano",
}: {
  document: Detail["document"];
  version: DocumentVersionView;
  versions?: DocumentVersionView[];
  canAnnotate: boolean;
  /** Columna donde se escribe y se marca; null = sin redactor (solo consulta). */
  asideTarget: HTMLElement | null;
  /** Aviso corto abajo a la izquierda (por ejemplo, «DWG de cruce»). */
  note?: ReactNode;
  /** Abre otra versión (la tira de debajo y el aviso de versión anterior). */
  onVersion?: (versionId: string) => void;
  /** «+ v3» al final de la tira (solo quien tramita). */
  addVersion?: ReactNode;
  /** Se colocó una marca nueva: abrir la columna donde se escribe. */
  onCompose?: () => void;
  kind?: "plano" | "documento";
}) {
  const mode = useWorkspaceMode();
  const kind = viewerKind(version);
  const withComments = Boolean(onVersion) && kind === "pdf";
  // El propietario ve el plano y su estado, sin los comentarios de la revisión.
  const threads = useDocumentThreads(withComments && mode.seesComments ? document.id : undefined);
  const all = threads.data ?? [];
  const isCurrent = version.id === document.current_version_id;
  const current = versions.find((item) => item.id === document.current_version_id) ?? version;
  const strip = onVersion ? (
    <VersionStrip
      versions={versions}
      currentId={document.current_version_id}
      viewingId={version.id}
      onOpen={onVersion}
      add={addVersion}
    />
  ) : null;
  const download = (
    <DownloadOnDocument
      versionId={version.id}
      className={withComments ? "right-3 bottom-3" : "top-3 right-3"}
    />
  );
  const onPage = withComments ? (
    <>
      {download}
      <VersionCorner number={version.version_number} current={isCurrent} />
      {!isCurrent && (
        <span className="absolute top-2.5 left-1/2 z-[15] inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-surface px-3 py-1 text-caption whitespace-nowrap text-muted shadow-e2">
          <Icon name="history" size={14} />
          Versión anterior · solo consulta
          <button
            type="button"
            onClick={() => onVersion?.(current.id)}
            className="font-semibold text-accent-strong"
          >
            Ver v{current.version_number}
          </button>
        </span>
      )}
    </>
  ) : (
    download
  );
  // Solo Costasur escribe y marca; los demás responden debajo del documento.
  const comments = withComments
    ? {
        threads: all,
        dimmed: !isCurrent,
        onDraft: onCompose,
        below: (sheet: SheetContext) => (
          <>
            {strip}
            {mode.seesComments && (
              <CommentThreads
                documentId={document.id}
                threads={all}
                versionNumber={version.version_number}
                selectedId={sheet.selectedId}
                numbers={sheet.numbers}
                onSelect={(thread) => sheet.select(thread)}
                capture={(thread) => sheet.capture(thread)}
              />
            )}
          </>
        ),
        composer: (sheet: SheetContext) =>
          mode.canAnnotate ? (
            <CommentComposer
              sheet={sheet}
              documentId={document.id}
              threads={all}
              isCurrent={isCurrent}
              versionNumber={version.version_number}
              currentNumber={current.version_number}
              kind={label}
            />
          ) : null,
      }
    : {};
  return (
    <section
      className="relative flex h-full min-h-0 flex-col"
      aria-label={`Visor: ${document.title}`}
    >
      <Suspense fallback={<ViewerLoading label="Preparando visor…" />}>
        {kind === "pdf" && (
          <PdfViewer
            key={version.id}
            versionId={version.id}
            url={versionFileUrl(version.id)}
            canAnnotate={canAnnotate}
            layout="workspace"
            asideTarget={asideTarget}
            pageAction={onPage}
            {...comments}
          />
        )}
        {kind === "dxf" && (
          <div className="group/doc relative flex min-h-0 flex-1 flex-col overflow-auto p-3">
            <DxfViewer key={version.id} url={versionFileUrl(version.id)} />
            {download}
          </div>
        )}
        {(kind === "dwg" || kind === "ifc") && (
          <div className="group/doc relative flex min-h-0 flex-1 flex-col overflow-auto p-3">
            <ConvertedViewer key={version.id} versionId={version.id} format={kind} />
            {download}
          </div>
        )}
      </Suspense>
      {kind === "image" && (
        <div className="grid min-h-0 flex-1 place-items-center overflow-auto p-6">
          <div className="group/doc relative">
            <img
              src={versionFileUrl(version.id)}
              alt={`${document.title} (${versionLabel(version)})`}
              className="max-h-full rounded-control shadow-e2"
            />
            {download}
          </div>
        </div>
      )}
      {(kind === "docx" || kind === "other") && (
        <div className="grid flex-1 place-items-center p-6">
          <EmptyState
            icon="article"
            title={kind === "docx" ? "Documento Word" : "Archivo"}
            description="Este formato no tiene vista previa en el navegador. Descárgalo para consultarlo."
          />
        </div>
      )}
      {/* En los demás formatos, las versiones van al pie del visor. */}
      {strip && kind !== "pdf" && <div className="flex justify-center px-3 pt-1 pb-3">{strip}</div>}
      {note && (
        <p className="pointer-events-none absolute bottom-3 left-3 z-10 flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-caption text-info shadow-e1">
          {note}
        </p>
      )}
    </section>
  );
}

/** Esquina de la lámina con la versión que se ve: verde la vigente, gris una anterior. */
function VersionCorner({ number, current }: { number: number; current: boolean }) {
  return (
    <span
      aria-label={`Versión ${number}${current ? ", vigente" : ", anterior"}`}
      className={cn(
        "pointer-events-none absolute top-2.5 right-2.5 z-[15] inline-grid h-6 place-items-center rounded-full px-2 text-caption font-semibold",
        current ? "bg-accent text-white" : "bg-canvas-sunken text-muted",
      )}
    >
      v{number}
    </span>
  );
}
