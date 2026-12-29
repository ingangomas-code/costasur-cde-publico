import type { Project } from "@cde/shared";
import { useProjectDocuments } from "../../../features/documents";
import { CDE_STATE } from "../../../features/documents/labels";
import { categoryInfo } from "../../../features/review/categories";
import { ErrorState, Icon, SkeletonText } from "../../../ui";
import { LicensesPanel } from "./LicensesPanel";
import { OperationalStatusPanel } from "./OperationalStatusPanel";

interface ExpedienteGeneralTabProps {
  project: Project;
  /** Abre el documento en la pestaña «Planos y Visor» (como el MVP). */
  onOpenDocument: (documentId: string) => void;
}

/** Pestaña «Expediente General» de la ficha de Control de Obras del MVP. */
export function ExpedienteGeneralTab({ project, onOpenDocument }: ExpedienteGeneralTabProps) {
  const documents = useProjectDocuments(project.id);
  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <h2 className="text-title text-ink">Documentos del expediente</h2>
          {documents.isLoading && <SkeletonText lines={3} />}
          {documents.error ? (
            <ErrorState compact error={documents.error} onRetry={() => void documents.refetch()} />
          ) : null}
          {documents.data?.length === 0 && (
            <p className="text-sm text-muted">
              No hay documentos cargados todavía en este expediente.
            </p>
          )}
          {documents.data?.map((document) => (
            <button
              type="button"
              key={document.id}
              onClick={() => onOpenDocument(document.id)}
              className="flex w-full items-center gap-4 rounded-panel bg-canvas-sunken p-4 text-left transition-colors hover:bg-accent-soft"
            >
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                <Icon name={categoryInfo(document.category).icon} />
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className="line-clamp-2 block font-semibold break-words text-ink"
                  title={document.title}
                >
                  {document.title}
                </span>
                <span className="mt-1 block text-caption text-muted">
                  {categoryInfo(document.category).label} · {CDE_STATE[document.cde_state].label}
                </span>
              </span>
              <Icon name="arrow_forward" className="text-muted" />
            </button>
          ))}
        </div>
        <OperationalStatusPanel project={project} />
      </div>
      <LicensesPanel projectId={project.id} phase={project.phase} />
    </div>
  );
}
