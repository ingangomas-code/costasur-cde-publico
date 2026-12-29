import type { DocumentSlot, ProjectSlots } from "@cde/shared";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { cn, ErrorState, Skeleton } from "../../ui";
import type { ReviewRow } from "../architect/reviewStatus";
import { useProject } from "../projects/api";
import { useStageReviews } from "../review/api";
import { useCorrespondence, useProjectSlots } from "./api";
import { firstPick, unreadCount, type CostasurPick } from "./costasur";
import { CostasurDetails } from "./CostasurDetails";
import { CostasurList } from "./CostasurList";
import { CostasurViewer } from "./CostasurViewer";
import { EdgeToggle } from "./EdgeToggle";
import { chooseStage, firstWithDocument, isModifyingPhase, sheetsOf, slotId } from "./logic";
import {
  workspaceMode,
  WorkspaceModeContext,
  type WorkspaceAudience,
  type WorkspaceMode,
  type WorkspaceReview,
} from "./mode";
import { ReviewSidebar } from "./ReviewSidebar";
import { SlotSidebar } from "./SlotSidebar";
import { ViewerBar, type ViewerView } from "./ViewerBar";
import { WorkspaceViewer } from "./WorkspaceViewer";

/**
 * Anchos de las columnas según el ancho del visor (no de la ventana: el menú de la app resta).
 * Con 1000 px o más caben las tres; por debajo, la columna derecha se abre encima del documento,
 * y con menos de 760 px también la izquierda. Nunca se apilan encima del visor.
 */
function layoutFor(width: number) {
  const measured = width > 0;
  return {
    leftInline: !measured || width >= 760,
    rightInline: !measured || width >= 1000,
    leftWidth: width >= 1280 || !measured ? 304 : width >= 1000 ? 280 : 264,
    rightWidth: width >= 1280 || !measured ? 336 : 312,
  };
}

/** Anchos de las columnas cuando se abren encima del documento (pantallas estrechas). */
const OVERLAY = { left: "min(320px, 88%)", right: "min(344px, 92%)" };

interface Selection {
  slot: string;
  documentId: string | null;
  versionId: string | null;
}

/**
 * Visor de Planos y Documentos del expediente (ADR 0019). Arriba, su barra con el switch Planos /
 * Documentación; debajo, tres columnas: a la izquierda la lista (espacios por grupo, o lo que
 * emitió Costasur), en el centro el documento y a la derecha la revisión o los detalles. Es el
 * mismo para todos los perfiles: `audience` ajusta lo que cada rol ve y hace, y `review` añade
 * el dictamen (Revisión Técnica y departamentos).
 */
export function ExpedienteWorkspace({
  projectId,
  reviews: reviewsProp,
  audience = "tramita",
  review,
}: {
  projectId: string;
  /** Dictámenes del expediente; si se omiten, el visor los pide (solo si el rol los ve). */
  reviews?: ReviewRow[] | undefined;
  audience?: WorkspaceAudience;
  review?: WorkspaceReview;
}) {
  const mode = useMemo(() => workspaceMode(audience, review), [audience, review]);
  const query = useProjectSlots(projectId);
  const project = useProject(projectId);
  const correspondence = useCorrespondence(projectId);
  const ownReviews = useStageReviews(projectId, reviewsProp === undefined && mode.seesReviews);
  const reviews = mode.seesReviews
    ? (reviewsProp ?? (ownReviews.data as ReviewRow[] | undefined))
    : undefined;

  const [section, setSection] = useState<HTMLElement | null>(null);
  const width = useWidth(section);
  const fullscreen = useFullscreen(section);
  const layout = layoutFor(width);
  const [view, setView] = useState<ViewerView>("planos");
  // Documentación se monta la primera vez que se abre y luego se conserva (como Planos).
  const [docsSeen, setDocsSeen] = useState(false);
  // null = según el ancho: abiertos si caben en su columna.
  const [leftChoice, setLeft] = useState<boolean | null>(null);
  const [rightChoice, setRight] = useState<boolean | null>(null);
  const left = leftChoice ?? layout.leftInline;
  // Quien dictamina tiene el dictamen a la vista desde el principio: si no cabe en su columna,
  // se abre encima del borde del documento (y se pliega con su flechita). [0091] La derecha es
  // para escribir y marcar: quien solo lee y responde empieza con ella plegada.
  const reviewing = Boolean(review?.stage);
  const right = rightChoice ?? ((layout.rightInline && mode.canAnnotate) || reviewing);
  // Cada marca nueva abre la columna derecha en «Comentar».
  const [composeSignal, setComposeSignal] = useState({ planos: 0, documentacion: 0 });
  const [docsComposer, setDocsComposer] = useState<HTMLDivElement | null>(null);
  const [commentsTarget, setCommentsTarget] = useState<HTMLDivElement | null>(null);
  const [barTarget, setBarTarget] = useState<HTMLDivElement | null>(null);
  const [picked, setSelection] = useState<Selection | null>(null);
  const [costasurChoice, setCostasurPick] = useState<CostasurPick | null>(null);
  const letters = correspondence.data;
  // Hasta que se elija otro, la carta más reciente (nunca un aviso: abrirlo lo marca leído).
  const costasurPick = costasurChoice ?? (letters ? firstPick(letters) : null);

  // La base dice qué permite a cada quien; el visor además deja llenar los espacios solo a quien
  // tramita (y deshacer un «no aplica» también a Arquitectura).
  const data = useMemo(
    () => (query.data ? forRole(query.data, mode) : query.data),
    [mode, query.data],
  );
  const slots = useMemo(() => data?.slots ?? [], [data]);
  const stage = data ? chooseStage(data.stages).current?.stage : undefined;

  // Hasta que se elija otro, abre el primer plano cargado de la etapa (preferido el PDF).
  const first = picked ? undefined : firstWithDocument(slots, stage, review?.categories);
  const selection: Selection | null =
    picked ??
    (first ? { slot: slotId(first), documentId: first.documents[0]!.id, versionId: null } : null);

  if (query.isPending) return <Skeleton className="h-[680px] w-full rounded-panel" />;
  if (query.isError || !data) {
    return (
      <ErrorState
        error={query.error}
        title="No fue posible cargar los documentos del expediente"
        onRetry={() => void query.refetch()}
      />
    );
  }
  if (!stage) return null;

  const planos = view === "planos";
  const slot = slots.find((item) => slotId(item) === selection?.slot) ?? null;
  const sheet = slot
    ? (sheetsOf(slots, slot.stage).find((item) =>
        item.slots.some((s) => slotId(s) === slotId(slot)),
      ) ?? null)
    : null;
  const documentId =
    selection?.documentId && slot?.documents.some((d) => d.id === selection.documentId)
      ? selection.documentId
      : null;

  // Cartas de Costasur o formularios del expediente (0091).
  const costasurDocument =
    costasurPick?.kind === "document"
      ? ([
          ...(letters?.documents ?? []),
          ...(letters?.forms ?? []),
          ...(letters?.others ?? []),
        ].find((item) => item.id === costasurPick.id) ?? null)
      : null;
  const costasurMessage =
    costasurPick?.kind === "message"
      ? (letters?.messages.find((item) => item.id === costasurPick.id) ?? null)
      : null;

  function select(next: DocumentSlot, nextDocument: string | null) {
    setSelection({ slot: slotId(next), documentId: nextDocument, versionId: null });
    if (!layout.leftInline) setLeft(false);
  }
  function pickCostasur(next: CostasurPick) {
    setCostasurPick(next);
    if (!layout.leftInline) setLeft(false);
  }
  function compose() {
    setRight(true);
    setComposeSignal((value) => ({ ...value, [view]: value[view] + 1 }));
  }
  function changeView(next: ViewerView) {
    setView(next);
    if (next === "documentacion") setDocsSeen(true);
  }
  function toggleFullscreen() {
    if (!section) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void section.requestFullscreen?.().catch(() => undefined);
  }

  const leftCol = layout.leftInline && left ? `${layout.leftWidth}px` : "0px";
  const rightCol = layout.rightInline && right ? `${layout.rightWidth}px` : "0px";
  // Solo las columnas en línea: un lateral que se abre encima no ocupa celda de la cuadrícula.
  const columns = [
    layout.leftInline ? leftCol : null,
    "minmax(0,1fr)",
    layout.rightInline ? rightCol : null,
  ]
    .filter(Boolean)
    .join(" ");

  // Las flechitas van sobre el borde de su columna; plegada, junto al borde del visor.
  const leftEdge: CSSProperties = !left
    ? { left: 8 }
    : layout.leftInline
      ? { left: -14 }
      : { left: `calc(${OVERLAY.left} - 14px)` };
  const rightEdge: CSSProperties = !right
    ? { right: 8 }
    : layout.rightInline
      ? { right: -14 }
      : { right: `calc(${OVERLAY.right} - 14px)` };

  return (
    <WorkspaceModeContext.Provider value={mode}>
      <section
        ref={setSection}
        aria-label="Visor de Planos y Documentos"
        className={cn(
          "@container relative flex flex-col overflow-hidden bg-surface",
          fullscreen ? "h-dvh" : "border-t border-line",
        )}
      >
        <ViewerBar
          view={view}
          onView={changeView}
          unread={unreadCount(letters)}
          projectCode={project.data?.project.project_code}
          fullscreen={fullscreen}
          onFullscreen={toggleFullscreen}
          onTarget={setBarTarget}
        />
        <div
          className={cn(
            "grid min-h-0 transition-[grid-template-columns] duration-200",
            // Escritorio: la hoja menos la TopBar, las pestañas y la barra del visor.
            fullscreen
              ? "flex-1"
              : "h-[calc(100dvh-6.5rem)] min-h-[480px] md:h-[calc(100dvh-10.9rem)]",
          )}
          // Fila fija: el centro se desplaza por dentro (los comentarios van bajo el plano).
          style={{ gridTemplateColumns: columns, gridTemplateRows: "minmax(0,1fr)" }}
        >
          <aside
            aria-label={planos ? "Documentos del expediente" : "Documentación del expediente"}
            data-glass="pane"
            className={cn(
              "min-w-0 overflow-hidden border-r border-line bg-surface",
              !layout.leftInline &&
                "absolute top-13 bottom-0 left-0 z-20 rounded-r-panel shadow-e2",
              !left && (layout.leftInline ? "border-r-0" : "hidden"),
            )}
            style={layout.leftInline ? undefined : { width: OVERLAY.left }}
          >
            <div
              className="relative h-full"
              style={layout.leftInline ? { width: layout.leftWidth } : undefined}
            >
              <div className={cn("h-full", !planos && "hidden")}>
                <SlotSidebar
                  projectId={projectId}
                  data={data}
                  selectedDocumentId={documentId}
                  onSelect={select}
                />
              </div>
              {docsSeen && (
                <div className={cn("h-full", planos && "hidden")}>
                  {letters ? (
                    <CostasurList
                      data={letters}
                      projectType={data.project_type}
                      picked={costasurPick}
                      onPick={pickCostasur}
                    />
                  ) : correspondence.isError ? (
                    <ErrorState
                      compact
                      error={correspondence.error}
                      title="No fue posible cargar la documentación"
                      onRetry={() => void correspondence.refetch()}
                    />
                  ) : (
                    <Skeleton className="m-4 h-40 rounded-panel" />
                  )}
                </div>
              )}
            </div>
          </aside>

          <div className="canvas-dots relative min-w-0">
            <div className={cn("h-full", !planos && "hidden")}>
              <WorkspaceViewer
                projectId={projectId}
                slot={slot}
                sheetLabel={sheet?.label ?? ""}
                documentId={documentId}
                versionId={selection?.versionId ?? null}
                onSelect={select}
                reviews={reviews}
                asideTarget={commentsTarget}
                barTarget={planos ? barTarget : null}
                onVersion={(versionId) => selection && setSelection({ ...selection, versionId })}
                onCompose={compose}
                modifying={isModifyingPhase(data.phase)}
              />
            </div>
            {docsSeen && (
              <div className={cn("h-full", planos && "hidden")}>
                <CostasurViewer
                  projectId={projectId}
                  document={costasurDocument}
                  message={costasurMessage}
                  barTarget={planos ? null : barTarget}
                  asideTarget={docsComposer}
                  onCompose={compose}
                />
              </div>
            )}
            <EdgeToggle
              side="left"
              open={left}
              label={left ? "Ocultar la lista" : "Mostrar la lista"}
              onClick={() => setLeft(!left)}
              style={leftEdge}
            />
            <EdgeToggle
              side="right"
              open={right}
              label={`${right ? "Ocultar" : "Mostrar"} ${
                planos && reviewing
                  ? "el dictamen"
                  : mode.canAnnotate
                    ? "la revisión"
                    : "los detalles"
              }`}
              onClick={() => setRight(!right)}
              style={rightEdge}
            />
          </div>

          {/* Siempre montada (oculta si está plegada): el visor PDF dibuja ahí sus comentarios. */}
          <aside
            aria-label={
              mode.canAnnotate
                ? planos
                  ? "Revisión de la lámina"
                  : "Revisión del documento"
                : planos
                  ? "Detalles de la lámina"
                  : "Detalles del documento"
            }
            data-glass="pane"
            className={cn(
              "min-w-0 overflow-hidden border-l border-line bg-surface",
              !layout.rightInline &&
                "absolute top-13 right-0 bottom-0 z-20 rounded-l-panel shadow-e2",
              !right && (layout.rightInline ? "border-l-0" : "hidden"),
            )}
            style={layout.rightInline ? undefined : { width: OVERLAY.right }}
          >
            <div
              className="relative h-full"
              style={layout.rightInline ? { width: layout.rightWidth } : undefined}
            >
              <div className={cn("h-full", !planos && "hidden")}>
                <ReviewSidebar
                  projectId={projectId}
                  sheet={sheet}
                  slot={slot}
                  documentId={documentId}
                  versionId={selection?.versionId ?? null}
                  reviews={reviews}
                  onCommentsTarget={setCommentsTarget}
                  composeSignal={composeSignal.planos}
                />
              </div>
              {docsSeen && (
                <div className={cn("h-full", planos && "hidden")}>
                  <CostasurDetails
                    document={costasurDocument}
                    message={costasurMessage}
                    onComposerTarget={setDocsComposer}
                    composeSignal={composeSignal.documentacion}
                  />
                </div>
              )}
            </div>
          </aside>
        </div>
      </section>
    </WorkspaceModeContext.Provider>
  );
}

/** Los mismos espacios, con las acciones que corresponden al rol (nunca más de lo que da la base). */
function forRole(data: ProjectSlots, mode: WorkspaceMode): ProjectSlots {
  // El contratista llena los espacios si el propietario lo nombró quien tramita (la base se lo
  // dice dejándole marcar «no aplica» o añadir niveles en la etapa en curso) y, con la obra
  // autorizada, en una modificación abierta: ahí la base también le deja cargar (0084).
  const submitter = data.stages.some((stage) => stage.can_waive || stage.can_add_level);
  const fills =
    mode.fillsSlots &&
    !mode.readOnly &&
    (mode.audience !== "contratista" || submitter || isModifyingPhase(data.phase));
  const revokes = mode.revokesWaivers && !mode.readOnly;
  return {
    ...data,
    slots: data.slots.map((slot) => ({ ...slot, can_upload: slot.can_upload && fills })),
    stages: data.stages.map((stage) => ({
      ...stage,
      can_waive: stage.can_waive && fills,
      can_add_level: stage.can_add_level && fills,
      can_revoke_waiver: stage.can_revoke_waiver && revokes,
    })),
  };
}

/** Ancho del contenedor (0 hasta medirlo). */
function useWidth(element: HTMLElement | null) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return width;
}

/** Si el visor está a pantalla completa. */
function useFullscreen(element: HTMLElement | null) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const sync = () => setFull(Boolean(element) && document.fullscreenElement === element);
    sync();
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [element]);
  return full;
}
