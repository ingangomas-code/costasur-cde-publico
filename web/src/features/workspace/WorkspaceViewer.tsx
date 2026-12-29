import type { DocumentSlot } from "@cde/shared";
import { createPortal } from "react-dom";
import { EmptyState, Icon, StatusBadge } from "../../ui";
import { ReviewIndicators } from "../architect/ReviewIndicators";
import type { ReviewRow } from "../architect/reviewStatus";
import { DocumentCanvas, useOpenVersion } from "./DocumentCanvas";
import { FORMAT_LABEL, STATUS_VIEW } from "./logic";
import { useWorkspaceMode } from "./mode";
import { SlotCard, useSlotUpload } from "./SlotCard";
import { BarDocument } from "./ViewerBar";
import { AddVersionChip } from "./VersionStrip";

interface WorkspaceViewerProps {
  projectId: string;
  slot: DocumentSlot | null;
  sheetLabel: string;
  documentId: string | null;
  versionId: string | null;
  onSelect: (slot: DocumentSlot, documentId: string | null) => void;
  reviews: ReviewRow[] | undefined;
  /** Columna derecha donde el visor PDF dibuja sus anotaciones. */
  asideTarget: HTMLElement | null;
  /** Barra superior del visor: ahí van el nombre, el estado y la descarga del documento. */
  barTarget: HTMLElement | null;
  /** Abre otra versión del documento (la tira de debajo). */
  onVersion: (versionId: string) => void;
  /** Se colocó una marca nueva: abrir la columna donde se escribe. */
  onCompose: () => void;
  /** Modificación abierta con la obra autorizada: un plano aprobado admite versión nueva. */
  modifying?: boolean;
}

/** Centro del visor (Planos): el plano del espacio elegido, su versión y su estado. */
export function WorkspaceViewer(props: WorkspaceViewerProps) {
  const { slot, documentId } = props;
  if (!slot) {
    return (
      <div className="grid h-full place-items-center p-6">
        <EmptyState
          compact
          icon="draft"
          title="Elige un plano"
          description="Los documentos del expediente están a la izquierda: al cargarlos se quedan ahí y se abren aquí."
        />
      </div>
    );
  }
  if (!documentId) return <EmptySlot {...props} slot={slot} />;
  return <OpenDocument {...props} slot={slot} documentId={documentId} />;
}

function EmptySlot({
  projectId,
  slot,
  sheetLabel,
  onSelect,
  barTarget,
}: WorkspaceViewerProps & { slot: DocumentSlot }) {
  const name = `${FORMAT_LABEL[slot.format]} ${sheetLabel}`;
  const status = STATUS_VIEW[slot.status];
  return (
    <div className="grid h-full place-items-center p-6">
      {barTarget &&
        createPortal(
          <BarDocument title={name}>
            <StatusBadge size="sm" tone={status.tone} label={status.label} />
          </BarDocument>,
          barTarget,
        )}
      <div className="w-full max-w-sm space-y-4 text-center">
        <Icon name="upload_file" size={36} className="mx-auto text-subtle" />
        <p className="text-body text-muted">
          {slot.rule === "obligatorio"
            ? `Falta el ${name}. Es obligatorio para aprobar, pero puedes cargarlo cuando lo tengas.`
            : `«${name}» es opcional o «si aplica».`}
        </p>
        <SlotCard
          projectId={projectId}
          slot={slot}
          sheetLabel={sheetLabel}
          selectedDocumentId={null}
          onSelect={onSelect}
        />
      </div>
    </div>
  );
}

function OpenDocument({
  projectId,
  slot,
  sheetLabel,
  documentId,
  versionId,
  reviews,
  asideTarget,
  barTarget,
  onSelect,
  onVersion,
  onCompose,
  modifying = false,
}: WorkspaceViewerProps & { slot: DocumentSlot; documentId: string }) {
  const mode = useWorkspaceMode();
  const open = useOpenVersion(documentId, versionId);
  // «+ v3» en la tira: quien llena el espacio (quien tramita o el contratista, si la base se lo
  // deja) somete la versión nueva; un plano aprobado, solo con una modificación abierta.
  const upload = useSlotUpload(projectId, slot, (id) => onSelect(slot, id));
  if (open.state !== "ready") return open.view;

  const { document, version, versions, isCurrent, sealable } = open;
  const canVersion = slot.can_upload && !slot.multiple && (slot.status !== "aprobado" || modifying);
  const last = versions[versions.length - 1]?.version_number ?? version.version_number;
  const status = STATUS_VIEW[slot.status];
  const cross = slot.format === "dwg" && !slot.multiple;
  const title = slot.multiple
    ? version.original_filename
    : `${FORMAT_LABEL[slot.format]} ${sheetLabel}`;

  return (
    <>
      {barTarget &&
        createPortal(
          <BarDocument
            title={title}
            versionId={version.id}
            sealable={sealable && isCurrent}
            olderVersion={!isCurrent}
            versionNumber={version.version_number}
          >
            {/* En el PDF vigente, el sello y el dictamen; en lo demás, el estado del espacio. */}
            {slot.format === "pdf" && isCurrent ? (
              <ReviewIndicators
                document={{ ...document, current_version: version }}
                reviews={reviews}
                className="flex-nowrap"
                dictamenClassName="hidden @7xl:inline-flex"
              />
            ) : (
              <StatusBadge size="sm" tone={status.tone} label={status.label} />
            )}
          </BarDocument>,
          barTarget,
        )}
      <DocumentCanvas
        document={document}
        version={version}
        versions={versions}
        canAnnotate={isCurrent && mode.canAnnotate}
        asideTarget={asideTarget}
        onVersion={onVersion}
        onCompose={onCompose}
        addVersion={
          canVersion ? (
            <>
              <AddVersionChip
                next={last + 1}
                busy={upload.busy}
                progress={upload.progress}
                onPick={upload.pick}
              />
              {upload.input}
            </>
          ) : undefined
        }
        note={
          cross ? (
            <>
              <Icon name="compare_arrows" size={16} />
              DWG de cruce: se mide y se compara con el PDF; no se sella
            </>
          ) : null
        }
      />
    </>
  );
}
