import type { ProjectPhase, ProjectType } from "@cde/shared";
import { useState } from "react";
import {
  DocumentUploadButton,
  DocumentViewer,
  useWorkspaceFocus,
  type DocumentWithCurrent,
} from "../documents";
import { cn, EmptyState, ErrorState, Icon, SkeletonText } from "../../ui";
import {
  ANNEX_CATEGORY,
  architectGates,
  canUploadSheet,
  extraDocuments,
  extraSheet,
  matchSheets,
  sheetsForType,
  VIEW_CATEGORIES,
  type PlanView,
} from "./plans";
import type { ReviewRow } from "./reviewStatus";
import { SheetRow } from "./SheetRow";

interface PlanSetPanelProps {
  projectId: string;
  phase: ProjectPhase;
  documents: DocumentWithCurrent[] | undefined;
  documentsLoading: boolean;
  documentsError: unknown;
  reviews: ReviewRow[] | undefined;
  /** R3.4: modificación abierta con la obra activa (nuevas versiones del juego ejecutivo). */
  modifying?: boolean;
  /** Tipo de trámite: decide qué hojas se piden (G3) y si hay anteproyecto. */
  projectType?: ProjectType | null;
}

/**
 * «Planos y hojas»: pestañas de anteproyecto y planos técnicos, y una sola lista donde cada
 * hoja muestra su sello de estado (aprobado, en revisión, devuelto…) y, si toca, su botón de
 * carga. A la derecha, el visor de la hoja seleccionada (con su selector de versiones y la
 * descarga). No hay una segunda lista de documentos más abajo.
 */
export function PlanSetPanel({
  projectId,
  phase,
  documents,
  documentsLoading,
  documentsError,
  reviews,
  modifying = false,
  projectType = null,
}: PlanSetPanelProps) {
  // Paneles y la vía de registro no pasan por anteproyecto: esa pestaña no aplica.
  const hasAnteproject =
    !projectType || ["obra_nueva", "remodelacion", "anexo"].includes(projectType);
  const gates = architectGates(phase, modifying);
  const [view, setView] = useState<PlanView>(
    !hasAnteproject || phase === "planos_tecnicos" || phase === "obra_activa"
      ? "planos_tecnicos"
      : "anteproyecto",
  );
  const { selectedId, setSelectedId, ref: viewerRef } = useWorkspaceFocus<HTMLDivElement>();
  const all = documents ?? [];
  const { main, optional } = sheetsForType(view, projectType);
  const rows = matchSheets(main, all);
  const optionalRows = matchSheets(optional, all);
  const extras = extraDocuments(view, all);
  const inView = all.filter((document) => VIEW_CATEGORIES[view].includes(document.category));
  const selected =
    inView.find((document) => document.id === selectedId) ??
    rows.find((row) => row.document)?.document ??
    null;
  const canUploadView = view === "anteproyecto" ? gates.anteproyecto : gates.planosTecnicos;

  return (
    <section className="@container overflow-hidden rounded-panel bg-canvas-sunken">
      <header className="border-b border-line bg-surface px-5 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-ink text-white">
            <Icon name="architecture" size={20} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-ink">Planos y hojas</p>
            <p className="truncate text-caption text-muted">
              {canUploadView ? "Carga habilitada" : "Solo lectura en esta fase"}
            </p>
          </div>
        </div>
      </header>

      <div className="flex gap-2 border-b border-line bg-surface p-2" role="tablist">
        {hasAnteproject && (
          <ViewTab
            active={view === "anteproyecto"}
            onClick={() => setView("anteproyecto")}
            label="Anteproyecto"
          />
        )}
        <ViewTab
          active={view === "planos_tecnicos"}
          disabled={!gates.technicalVisible}
          onClick={() => setView("planos_tecnicos")}
          label="Planos técnicos"
        />
      </div>

      {documentsLoading && (
        <div className="p-6">
          <SkeletonText lines={5} />
        </div>
      )}
      {documentsError ? (
        <ErrorState error={documentsError} title="No fue posible cargar los planos" />
      ) : null}

      {documents && (
        <div className="grid grid-cols-1 @5xl:grid-cols-[320px_minmax(0,1fr)]">
          <aside className="border-b border-line bg-canvas-sunken p-4 @5xl:border-r @5xl:border-b-0">
            <p className="px-1 text-caption text-muted">
              {view === "anteproyecto" ? "Paquete de anteproyecto" : "Planos por disciplina"}
            </p>
            <ul className="mt-3 space-y-2">
              {rows.map(({ sheet, document }) => (
                <SheetRow
                  key={sheet.key}
                  projectId={projectId}
                  sheet={sheet}
                  document={document}
                  reviews={reviews}
                  canUpload={canUploadSheet(sheet, phase, modifying)}
                  revising={modifying && phase === "obra_activa"}
                  selected={Boolean(document && selected?.id === document.id)}
                  onSelect={setSelectedId}
                />
              ))}
            </ul>
            {optionalRows.length > 0 && (
              <details className="mt-4 rounded-panel border border-line bg-surface p-3">
                <summary className="cursor-pointer text-caption text-muted">
                  Otras disciplinas (opcionales en este trámite)
                </summary>
                <ul className="mt-3 space-y-2">
                  {optionalRows.map(({ sheet, document }) => (
                    <SheetRow
                      key={sheet.key}
                      projectId={projectId}
                      sheet={{ ...sheet, optional: true }}
                      document={document}
                      reviews={reviews}
                      canUpload={canUploadSheet(sheet, phase, modifying)}
                      revising={modifying && phase === "obra_activa"}
                      selected={Boolean(document && selected?.id === document.id)}
                      onSelect={setSelectedId}
                    />
                  ))}
                </ul>
              </details>
            )}
            {extras.length > 0 && (
              <ul className="mt-2 space-y-2">
                {extras.map((document) => (
                  <SheetRow
                    key={document.id}
                    projectId={projectId}
                    sheet={extraSheet(document)}
                    document={document}
                    reviews={reviews}
                    canUpload={canUploadView}
                    revising={modifying && phase === "obra_activa"}
                    selected={selected?.id === document.id}
                    onSelect={setSelectedId}
                  />
                ))}
              </ul>
            )}
            {canUploadView && (
              <div className="mt-4">
                <DocumentUploadButton
                  projectId={projectId}
                  category={view === "anteproyecto" ? ANNEX_CATEGORY : "cad"}
                  categories={VIEW_CATEGORIES[view]}
                  label="Agregar otro documento"
                  onUploaded={setSelectedId}
                />
              </div>
            )}
          </aside>

          <div ref={viewerRef} className="min-h-[420px] scroll-mt-24 bg-canvas-sunken p-4 md:p-6">
            {selected ? (
              <div className="mx-auto max-w-[900px]">
                <DocumentViewer key={selected.id} documentId={selected.id} reviews={reviews} />
              </div>
            ) : (
              <EmptyState
                compact
                icon="draft"
                title="Selecciona una hoja"
                description="Las hojas predefinidas aparecen a la izquierda y quedarán disponibles aquí cuando se carguen."
              />
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function ViewTab({
  active,
  disabled,
  onClick,
  label,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex flex-1 items-center justify-center gap-1 rounded-lg px-4 py-3 text-sm font-semibold transition-colors",
        active ? "bg-surface text-accent-strong shadow-e1" : "text-muted hover:bg-canvas-sunken",
        "disabled:cursor-not-allowed disabled:opacity-50",
      )}
    >
      {label}
      {disabled && <Icon name="lock" size={16} />}
    </button>
  );
}
