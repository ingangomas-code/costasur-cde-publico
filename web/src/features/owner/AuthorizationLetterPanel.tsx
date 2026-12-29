import { documentReviewStatus, type ReviewRow } from "../architect/reviewStatus";
import { AuthorizationEvidence } from "../authorization/AuthorizationEvidence";
import { DocumentUploadButton, useProjectDocuments } from "../documents";
import { SectionTitle } from "../portal/PageLayout";
import { ErrorState, Icon, SkeletonText, StatusBadge } from "../../ui";

interface AuthorizationLetterPanelProps {
  projectId: string;
  /** Solo en autorización inicial se puede cargar o sustituir la carta (gate de la BD). */
  canUpload: boolean;
  /** Revisiones visibles (el propietario no las ve: el estado sale del estado CDE). */
  reviews?: ReviewRow[];
  description?: string;
}

/** Carta de autorización del propietario: estado de revisión y carga (v1 o nueva versión). */
export function AuthorizationLetterPanel({
  projectId,
  canUpload,
  reviews,
  description = "Arquitectura revisa la carta antes de habilitar al arquitecto en el expediente.",
}: AuthorizationLetterPanelProps) {
  const documents = useProjectDocuments(projectId);
  const letter = documents.data?.find(
    (document) => document.category === "autorizacion" && document.cde_state !== "archive",
  );
  const status = documentReviewStatus(letter, reviews);

  return (
    <section className="rounded-panel border border-line bg-surface p-6">
      <div className="flex items-start gap-3">
        <Icon name="contract" size={30} className="text-accent" />
        <div className="min-w-0 flex-1">
          <SectionTitle
            eyebrow="Autorización inicial"
            title="Carta de autorización"
            aside={
              letter && <StatusBadge tone={status.tone} icon={status.icon} label={status.label} />
            }
          />
          <p className="mt-2 text-sm text-muted">{description}</p>
        </div>
      </div>
      <div className="mt-5">
        {documents.isLoading && <SkeletonText lines={2} />}
        {documents.error ? <ErrorState error={documents.error} compact /> : null}
        {documents.data && (
          <div className="flex flex-col gap-3 rounded-panel bg-canvas-sunken p-4 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0 text-sm">
              <p className="font-semibold text-ink">
                {letter ? letter.title : "Aún no se ha cargado la carta"}
              </p>
              {letter && status.versionNumber && (
                <p className="mt-1 text-muted">Versión vigente v{status.versionNumber}</p>
              )}
              {status.comment && status.needsNewVersion && (
                <p className="mt-2 text-danger">{status.comment}</p>
              )}
            </div>
            {canUpload && (!letter || status.needsNewVersion || status.key === "draft") && (
              <DocumentUploadButton
                projectId={projectId}
                category="autorizacion"
                documentId={letter?.id}
                fixedTitle={letter ? undefined : "Carta de autorización del propietario"}
                label={letter ? "Cargar nueva versión" : "Cargar carta"}
              />
            )}
          </div>
        )}
        {letter && (
          <div className="mt-4">
            <AuthorizationEvidence
              projectId={projectId}
              letterId={letter.id}
              canRegister={canUpload}
            />
          </div>
        )}
      </div>
    </section>
  );
}
