import type { BoundaryStatus, BoundaryValidation } from "@cde/shared";
import { useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { Button, ErrorState, SkeletonText, StatusBadge } from "../../ui";
import { DocumentUploadButton } from "../documents";
import { SectionTitle } from "../portal/PageLayout";
import { CheckRow } from "../works-registration/CheckRow";
import { boundaryKey, useBoundary } from "./api";
import {
  AnnexForm,
  EvaluationForm,
  LimitForm,
  ProposalForm,
  RequestForm,
  WithdrawButton,
} from "./BoundaryForms";
import {
  BOUNDARY_STATE,
  EVALUATION_LABEL,
  formatMoment,
  LIMIT_KIND,
  showsBoundaryCard,
} from "./labels";

/**
 * Validación de límites del título (R4.4, Manual 2026 §2.4): Mensura confirma el límite, quien
 * tramita somete la propuesta, Arquitectura evalúa (y el Directorio, si hay área anexa) y queda
 * la confirmación escrita. Las acciones las decide el servidor (`can`).
 */
export function BoundaryCard({ projectId }: { projectId: string }) {
  const query = useBoundary(projectId);
  const status = query.data;
  if (status && !showsBoundaryCard(status)) return null;
  const active = status?.active ?? null;
  const tone = active ? BOUNDARY_STATE[active.status] : null;

  return (
    <section
      className="rounded-panel border border-line bg-surface p-6"
      aria-label="Validación de límites del título"
    >
      <SectionTitle
        eyebrow={
          status?.villa_point ? "Punto de villa · Manual §2.4" : "Límites del título · Manual §2.4"
        }
        title="Validación de límites"
        aside={
          tone ? (
            <StatusBadge size="sm" tone={tone.tone} icon={tone.icon} label={tone.label} />
          ) : status?.confirmed ? (
            <StatusBadge size="sm" tone="success" icon="verified" label="Confirmada" />
          ) : status?.required ? (
            <StatusBadge size="sm" tone="warning" icon="priority_high" label="Obligatoria" />
          ) : null
        }
      />
      <div className="mt-4 space-y-4">
        {query.isLoading ? (
          <SkeletonText lines={3} />
        ) : query.error || !status ? (
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        ) : (
          <>
            <Intro status={status} />
            {active && <Steps projectId={projectId} status={status} active={active} />}
            {status.history.length > 0 && <History items={status.history} />}
            {!active && status.can.request && (
              <RequestForm projectId={projectId} again={status.history.length > 0} />
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Intro({ status }: { status: BoundaryStatus }) {
  return (
    <div className="space-y-2 text-sm text-muted">
      <p>
        {status.villa_point
          ? "En un punto de villa el título cubre la huella (o el recuadro) de la vivienda; el jardín y las áreas verdes son de Costasur. Nada sólido o permanente fuera de ese límite sin confirmación escrita."
          : "Los linderos del solar marcan el límite del título. Antes de diseñar o ejecutar algo que pueda quedar fuera, se valida con Costasur."}
      </p>
      {status.required && !status.confirmed && !status.active && (
        <p className="rounded-panel bg-warning-soft px-4 py-3 text-ink">
          Obligatoria en este trámite: sin la confirmación escrita, el anteproyecto no cierra.
        </p>
      )}
    </div>
  );
}

function Steps({
  projectId,
  status,
  active,
}: {
  projectId: string;
  status: BoundaryStatus;
  active: BoundaryValidation;
}) {
  const queryClient = useQueryClient();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: boundaryKey(projectId) });
  const { can } = status;
  const evaluated = active.evaluated_at && active.status !== "propuesta_sometida";

  return (
    <>
      <ol className="divide-y divide-line" aria-label="Pasos de la validación de límites">
        <CheckRow
          done={Boolean(active.limit_confirmed_at)}
          title="1. Confirmar el límite (Mensura)"
          detail={
            active.limit_kind
              ? `${LIMIT_KIND[active.limit_kind]}${active.limit_note ? ` · ${active.limit_note}` : ""}`
              : status.has_survey_plan
                ? "Mensura valida el límite con el levantamiento del expediente."
                : "Falta el levantamiento de límites en el expediente."
          }
          action={
            can.confirm_limit &&
            !status.has_survey_plan && (
              <DocumentUploadButton
                projectId={projectId}
                category="levantamiento_limites"
                fixedTitle="Levantamiento de límites (Mensura)"
                documentId={status.survey_document_id ?? undefined}
                label="Subir levantamiento"
                onUploaded={refresh}
              />
            )
          }
        >
          {status.survey_document_id && (
            <PlanPreview documentId={status.survey_document_id} label="Ver levantamiento" />
          )}
          {can.confirm_limit && status.has_survey_plan && (
            <LimitForm projectId={projectId} id={active.id} villaPoint={status.villa_point} />
          )}
        </CheckRow>
        <CheckRow
          done={Boolean(active.proposal_submitted_at) && active.status !== "limite_confirmado"}
          title="2. Someter la propuesta"
          detail={
            active.proposal_submitted_at && active.status !== "limite_confirmado"
              ? active.proposal_outside
                ? `Hay intervención fuera del límite: ${active.proposal_description ?? ""}`
                : "Todo lo propuesto queda dentro del límite."
              : status.proposal_plan_ready
                ? "Plano cargado. Indique si algo queda fuera del límite y sométalo."
                : "Plano o levantamiento con lo existente y lo propuesto, marcando el límite."
          }
          action={
            can.submit_proposal && (
              <DocumentUploadButton
                projectId={projectId}
                category="levantamiento_limites"
                fixedTitle="Existente y propuesto con límites"
                documentId={status.proposal_document_id ?? undefined}
                label={
                  status.proposal_document_id ? "Subir nueva versión del plano" : "Subir plano"
                }
                onUploaded={refresh}
              />
            )
          }
        >
          {status.proposal_document_id && (
            <PlanPreview documentId={status.proposal_document_id} label="Ver plano propuesto" />
          )}
          {can.submit_proposal && (
            <ProposalForm projectId={projectId} id={active.id} ready={status.proposal_plan_ready} />
          )}
        </CheckRow>
        <CheckRow
          done={false}
          title="3. Evaluación de Costasur"
          detail={
            active.status === "evaluacion_anexa"
              ? `Área anexa en el Directorio de Planificación. ${active.evaluation_note ?? ""}`
              : evaluated && active.evaluation_decision
                ? `${EVALUATION_LABEL[active.evaluation_decision]}: ${active.evaluation_note ?? ""}${
                    active.annex_decision === "no_posible"
                      ? ` · Área anexa no posible: ${active.annex_note ?? ""}`
                      : ""
                  }`
                : "Arquitectura decide si procede, si requiere ajustes o si se evalúa un área anexa."
          }
        >
          {can.evaluate && (
            <EvaluationForm
              projectId={projectId}
              id={active.id}
              outside={Boolean(active.proposal_outside)}
            />
          )}
          {can.decide_annex && <AnnexForm projectId={projectId} id={active.id} />}
        </CheckRow>
        <CheckRow
          done={false}
          title="4. Confirmación escrita"
          detail="No se ejecuta nada fuera del límite sin ella."
        />
      </ol>
      {can.withdraw && <WithdrawButton projectId={projectId} id={active.id} />}
    </>
  );
}

// El visor (pdf.js, DXF) se carga solo al abrir un plano.
const DocumentViewer = lazy(() =>
  import("../documents/DocumentViewer").then((m) => ({ default: m.DocumentViewer })),
);

/** «Ver plano»: abre el plano en la misma tarjeta para evaluarlo sin ir al centro documental. */
function PlanPreview({ documentId, label }: { documentId: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2">
      <Button
        size="sm"
        variant="secondary"
        icon={open ? "visibility_off" : "visibility"}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? "Ocultar plano" : label}
      </Button>
      {open && (
        <div className="mt-3 overflow-hidden rounded-panel border border-line">
          <Suspense fallback={<SkeletonText lines={4} />}>
            <DocumentViewer documentId={documentId} />
          </Suspense>
        </div>
      )}
    </div>
  );
}

function History({ items }: { items: BoundaryValidation[] }) {
  return (
    <ul className="space-y-2" aria-label="Validaciones anteriores">
      {items.map((v) => (
        <li key={v.id} className="rounded-panel bg-canvas-sunken px-4 py-3 text-sm">
          {v.status === "confirmada" ? (
            <>
              <p className="font-semibold text-ink">
                Confirmación escrita {v.confirmation_code}
                {v.confirmed_at && (
                  <span className="font-normal text-muted"> · {formatMoment(v.confirmed_at)}</span>
                )}
              </p>
              <p className="text-muted">
                {v.limit_kind && `${LIMIT_KIND[v.limit_kind]} · `}
                {v.confirmation_note}
              </p>
            </>
          ) : (
            <p className="text-muted">
              Solicitud retirada{v.closed_at ? ` el ${formatMoment(v.closed_at)}` : ""}
              {v.confirmation_note ? ` · ${v.confirmation_note}` : ""}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
