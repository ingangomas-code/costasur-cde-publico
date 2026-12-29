import type { DocumentSlot } from "@cde/shared";
import { useState, type ReactNode } from "react";
import { StageDecision } from "../../pages/mvp/review/StageDecisionAside";
import { cn, Icon, StatusBadge } from "../../ui";
import type { ReviewRow } from "../architect/reviewStatus";
import { SubmitDraftButton } from "../architect/SubmitDraftButton";
import { useDocument, useProjectDocuments } from "../documents/api";
import { REVIEW_DECISION_LABELS } from "../documents/labels";
import { formatDateTime } from "../documents/logic";
import { STAGE_CATEGORIES } from "../review/stages";
import { useRefreshAfterReview } from "../review/api";
import { shortDate } from "./costasur";
import { STATUS_VIEW, type SlotSheet } from "./logic";
import { slotStageOfReview, useWorkspaceMode, type WorkspaceReview } from "./mode";

type Tab = "comentar" | "dictamen" | "detalles";

interface ReviewSidebarProps {
  projectId: string;
  sheet: SlotSheet | null;
  slot: DocumentSlot | null;
  documentId: string | null;
  versionId: string | null;
  reviews: ReviewRow[] | undefined;
  /** El visor PDF dibuja ahí el redactor de comentarios (portal). */
  onCommentsTarget: (element: HTMLDivElement | null) => void;
  /** Cambia cada vez que se coloca una marca: se abre «Comentar». */
  composeSignal?: number;
}

/**
 * Columna derecha del visor (0091): solo para escribir y marcar. Costasur comenta la lámina
 * («Comentar»: el redactor lo dibuja el visor PDF), quien revisa dictamina («Dictamen») y todos
 * ven los «Detalles». Los comentarios y las versiones van debajo del plano.
 */
export function ReviewSidebar({
  projectId,
  sheet,
  slot,
  documentId,
  versionId,
  reviews,
  onCommentsTarget,
  composeSignal = 0,
}: ReviewSidebarProps) {
  const mode = useWorkspaceMode();
  // Quien dictamina abre directamente el dictamen; quien comenta, «Comentar»; los demás, los
  // detalles. Se deriva hasta que se elige una pestaña: la etapa del dictamen puede llegar después.
  const [chosen, setTab] = useState<Tab | null>(null);
  const fallback: Tab = mode.review?.stage
    ? "dictamen"
    : mode.canAnnotate
      ? "comentar"
      : "detalles";
  const tabs: { id: Tab; label: string; icon: string }[] = [
    ...(mode.canAnnotate
      ? [{ id: "comentar" as const, label: "Comentar", icon: "edit_note" }]
      : []),
    // El propietario y el contratista no ven los dictámenes: son internos de la revisión.
    ...(mode.seesReviews ? [{ id: "dictamen" as const, label: "Dictamen", icon: "gavel" }] : []),
    { id: "detalles", label: "Detalles", icon: "info" },
  ];
  const tab: Tab = chosen && tabs.some((item) => item.id === chosen) ? chosen : fallback;
  const document = slot?.documents.find((item) => item.id === documentId) ?? null;
  const isPdf = slot?.format === "pdf" && Boolean(document);
  const title = mode.canAnnotate ? "Revisión de la lámina" : "Detalles de la lámina";

  // Al colocar una marca en la lámina, se escribe aquí (se ajusta al renderizar, sin efecto).
  const [seenSignal, setSeenSignal] = useState(composeSignal);
  if (composeSignal !== seenSignal) {
    setSeenSignal(composeSignal);
    setTab("comentar");
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <p className={tabs.length > 1 ? "sr-only" : "px-5 pt-4 pb-2 text-heading text-ink"}>
        {title}
      </p>
      {tabs.length > 1 && (
        <div
          role="tablist"
          aria-label={title}
          className="cde-seg mx-3 mt-3 mb-1 flex gap-0.5 rounded-full bg-canvas-sunken p-1"
        >
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={cn(
                "inline-flex h-8 flex-auto items-center justify-center gap-1.5 rounded-full px-2 text-caption font-medium whitespace-nowrap transition-colors pointer-coarse:h-9",
                tab === item.id
                  ? "bg-surface text-ink shadow-raised"
                  : "font-normal text-muted hover:text-ink-soft",
              )}
            >
              <Icon name={item.icon} size={16} className={tab === item.id ? "text-accent" : ""} />
              {item.label}
            </button>
          ))}
        </div>
      )}

      {/* El redactor siempre está montado para quien comenta: el visor PDF lo dibuja ahí. */}
      {mode.canAnnotate && (
        <div className={cn("min-h-0 flex-1 overflow-y-auto p-3", tab !== "comentar" && "hidden")}>
          {!isPdf && (
            <p className="px-2 py-6 text-center text-body text-muted">
              {slot?.format === "dwg"
                ? "El DWG no lleva comentarios: se usa para medir y cruzar con el PDF."
                : document
                  ? "Este archivo no lleva comentarios en el visor."
                  : "Abre un PDF para comentar la lámina."}
            </p>
          )}
          <div ref={onCommentsTarget} />
        </div>
      )}

      {tab === "dictamen" && (
        // Margen inferior: «Registrar dictamen» siempre puede quedar por encima del orbe del asistente.
        <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-24">
          <Dictamen
            projectId={projectId}
            sheet={sheet}
            slot={slot}
            versionId={document?.version_id ?? null}
            documentId={document?.id ?? null}
            reviews={reviews}
            review={mode.review}
            canSubmitDraft={mode.fillsSlots && !mode.readOnly}
          />
        </div>
      )}

      {tab === "detalles" && (
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <Details slot={slot} documentId={document?.id ?? null} versionId={versionId} />
        </div>
      )}
    </div>
  );
}

/** Detalles de la versión que se ve; el plano cambia solo con una versión nueva. */
function Details({
  slot,
  documentId,
  versionId,
}: {
  slot: DocumentSlot | null;
  documentId: string | null;
  versionId: string | null;
}) {
  const mode = useWorkspaceMode();
  const detail = useDocument(documentId ?? undefined);
  if (!slot || !documentId) return <p className="text-body text-muted">Elige un plano.</p>;
  const current = detail.data?.document.current_version_id ?? null;
  const version = detail.data?.versions.find((item) => item.id === (versionId ?? current)) ?? null;
  const status = STATUS_VIEW[slot.status];
  return (
    <>
      <Fields>
        <Field label="Archivo">{version?.original_filename ?? "—"}</Field>
        <Field label="Versión">
          {version
            ? `v${version.version_number} · ${version.id === current ? "vigente" : "anterior"}`
            : "—"}
        </Field>
        <Field label="Fecha">{version ? shortDate(version.created_at) : "—"}</Field>
        <Field label="Estado">
          <StatusBadge size="sm" tone={status.tone} label={status.label} />
        </Field>
        <Field label="Cambios">Solo con una versión nueva; nadie edita el plano.</Field>
      </Fields>
      {slot.format === "pdf" && !mode.canAnnotate && mode.seesComments && (
        <p className="mt-4 flex items-start gap-2 rounded-panel bg-canvas-sunken p-3 text-caption text-muted">
          <Icon name="south" size={16} className="mt-0.5 shrink-0 text-subtle" />
          {mode.canReply
            ? "Los comentarios de Costasur están debajo del plano; respóndelos ahí."
            : "Los comentarios de Costasur están debajo del plano."}
        </p>
      )}
    </>
  );
}

function Fields({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-2.5">{children}</dl>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="text-label font-normal break-words text-ink">{children}</dd>
    </>
  );
}

function Dictamen({
  projectId,
  sheet,
  slot,
  documentId,
  versionId,
  reviews,
  review,
  canSubmitDraft,
}: {
  projectId: string;
  sheet: SlotSheet | null;
  slot: DocumentSlot | null;
  documentId: string | null;
  versionId: string | null;
  reviews: ReviewRow[] | undefined;
  review?: WorkspaceReview;
  canSubmitDraft: boolean;
}) {
  if (!slot || !sheet) return <p className="text-body text-muted">Elige un plano.</p>;
  const pdf = sheet.slots.find((item) => item.format === "pdf");
  const dwg = sheet.slots.find((item) => item.format === "dwg" && !item.multiple);
  const pdfVersion = pdf?.documents[0]?.version_id ?? null;
  const rows = (reviews ?? [])
    .filter((row) => row.document_version_id === pdfVersion)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  return (
    <div className="space-y-4">
      {pdf && dwg && (
        <p className="rounded-panel bg-info-soft px-3 py-2 text-caption text-info">
          Se sella el <strong>PDF</strong>. El DWG es para verificación y cruce: tiene que estar
          cargado y al día para sellar, pero no se sella.
        </p>
      )}
      {dwg?.status === "falta" && (
        <p className="rounded-panel bg-warning-soft px-3 py-2 text-caption text-warning">
          Falta el DWG de {sheet.label}. El PDF se puede revisar, pero Arquitectura no lo puede
          sellar hasta que esté cargado.
        </p>
      )}
      {dwg?.status === "desactualizado" && (
        <p className="rounded-panel bg-warning-soft px-3 py-2 text-caption text-warning">
          El DWG va por la v{dwg.documents[0]?.version_number} y el PDF por la v{dwg.pdf_version}.
          Sube el DWG al día para poder sellar.
        </p>
      )}
      {review && (
        <ReviewDecision projectId={projectId} pdf={pdf ?? null} reviews={reviews} review={review} />
      )}
      {canSubmitDraft &&
        slot.status === "borrador" &&
        slot.can_upload &&
        documentId &&
        versionId && (
          <div className="space-y-2 rounded-panel border border-line p-3">
            <p className="text-body text-ink-soft">Esta versión está en borrador.</p>
            <SubmitDraftButton
              projectId={projectId}
              documentId={documentId}
              versionId={versionId}
            />
          </div>
        )}
      {pdf?.documents[0]?.rejection_reason && pdf.status === "observado" && (
        <p className="rounded-panel bg-danger-soft px-3 py-2 text-caption text-danger">
          <strong>Observación: </strong>
          {pdf.documents[0].rejection_reason}
        </p>
      )}
      <div>
        <p className="mb-2 text-caption font-medium text-muted">
          Revisiones de la versión vigente del PDF
        </p>
        {rows.length === 0 ? (
          <p className="text-body text-muted">Todavía no hay dictámenes.</p>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((row) => (
              <li key={row.id} className="space-y-1 py-2.5 text-body">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">
                    {row.department_name ?? "Departamento"}
                  </span>
                  <DecisionBadge decision={row.decision} />
                </div>
                {row.comment && <p className="text-ink-soft">{row.comment}</p>}
                <p className="flex items-center gap-1 text-caption text-muted">
                  <Icon name="schedule" size={14} />
                  {row.reviewer_name ?? "Revisor"} · {formatDateTime(row.created_at)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * Dictamen de quien revisa (Revisión Técnica o un departamento) sobre la versión vigente del PDF
 * de la hoja: el DWG no se dictamina. Solo en la etapa que le toca y en las categorías que revisa.
 */
function ReviewDecision({
  projectId,
  pdf,
  reviews,
  review,
}: {
  projectId: string;
  pdf: DocumentSlot | null;
  reviews: ReviewRow[] | undefined;
  review: WorkspaceReview;
}) {
  const documents = useProjectDocuments(projectId);
  const refresh = useRefreshAfterReview(projectId);
  const pdfDocument = pdf?.documents[0] ?? null;
  const document = documents.data?.find((item) => item.id === pdfDocument?.id) ?? null;
  const reviewable =
    pdf !== null &&
    review.stage !== null &&
    slotStageOfReview(review.stage) === pdf.stage &&
    review.categories.includes(pdf.category) &&
    (review.disciplineReviewer ||
      (STAGE_CATEGORIES[review.stage as keyof typeof STAGE_CATEGORIES] ?? []).some(
        (category) => category === pdf.category,
      ));

  if (!review.stage) return <Notice text={review.noStageText} />;
  if (!pdf || !pdfDocument) return <Notice text="Esta hoja aún no tiene PDF que dictaminar." />;
  if (!reviewable) {
    return (
      <Notice
        text={
          review.disciplineReviewer
            ? "Este plano no es de su especialidad: lo consulta, pero lo dictamina su departamento."
            : "Este plano no se dictamina en la etapa en curso."
        }
      />
    );
  }
  return (
    <StageDecision
      projectId={projectId}
      document={document}
      reviews={reviews}
      stage={review.stage}
      noStageText={review.noStageText}
      approvalEffect={review.approvalEffect}
      onDecided={() => void refresh()}
      disciplineReviewer={review.disciplineReviewer}
    />
  );
}

function Notice({ text }: { text: string }) {
  return (
    <p className="flex items-start gap-2 rounded-panel bg-canvas-sunken p-3 text-caption text-muted">
      <Icon name="info" size={16} className="mt-0.5 shrink-0 text-subtle" />
      {text}
    </p>
  );
}

function DecisionBadge({ decision }: { decision: string }) {
  const view = REVIEW_DECISION_LABELS[decision as keyof typeof REVIEW_DECISION_LABELS];
  if (!view) return <StatusBadge size="sm" tone="neutral" label={decision} />;
  return <StatusBadge size="sm" tone={view.tone} icon={view.icon} label={view.label} />;
}
