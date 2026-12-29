import type { ChangeProposal, ProjectRequest } from "@cde/shared";
import { useState } from "react";
import { errorMessage } from "../../lib/api";
import { Button, ErrorState, SkeletonText, StatusBadge, useToast } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useCancelRequest, useSolicitudes, useWithdrawProposal } from "./api";
import { DecisionControls } from "./DecisionControls";
import { DEPARTMENT_LABEL, REQUEST_TYPE_LABEL, ROLE_LABEL, STATUS_BADGE } from "./labels";
import { SolicitudesModal } from "./SolicitudesModal";

const DAY = new Intl.DateTimeFormat("es-DO", {
  dateStyle: "medium",
  timeZone: "America/Santo_Domingo",
});
const MOMENT = new Intl.DateTimeFormat("es-DO", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Santo_Domingo",
});
const day = (value: string) => DAY.format(new Date(`${value}T12:00:00Z`));

/**
 * Solicitudes del expediente (0084): el botón «+ Solicitudes» para el propietario, el arquitecto
 * y el contratista, y la lista de propuestas y solicitudes con su estado. Los departamentos que
 * deciden ven aquí sus botones de aprobar y rechazar.
 */
export function SolicitudesCard({
  projectId,
  projectCode,
}: {
  projectId: string;
  projectCode: string;
}) {
  const query = useSolicitudes(projectId);
  const [open, setOpen] = useState(false);
  const data = query.data;
  const canAsk = Boolean(data?.role) && data?.phase !== "archivo";
  if (data && !canAsk && data.proposals.length === 0 && data.requests.length === 0) return null;

  return (
    <section
      id="solicitudes"
      className="rounded-panel border border-line bg-surface p-6"
      aria-label="Solicitudes del expediente"
    >
      <SectionTitle
        eyebrow="Expediente abierto"
        title="Solicitudes"
        aside={
          canAsk && (
            <Button size="sm" icon="add" onClick={() => setOpen(true)}>
              Solicitudes
            </Button>
          )
        }
      />
      <div className="mt-4 space-y-4">
        {query.isLoading ? (
          <SkeletonText lines={3} />
        ) : query.error || !data ? (
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        ) : data.proposals.length === 0 && data.requests.length === 0 ? (
          <p className="text-sm text-muted">
            Cambios, ampliaciones, área anexa, permisos fuera de horario, equipo pesado o reuniones:
            todo se pide desde «Solicitudes», sin abrir otro expediente.
          </p>
        ) : (
          <ul className="divide-y divide-line" aria-label="Propuestas y solicitudes">
            {data.proposals.map((proposal) => (
              <ProposalRow
                key={proposal.id}
                projectId={projectId}
                proposal={proposal}
                canDecide={data.can_decide_proposals}
              />
            ))}
            {data.requests.map((request) => (
              <RequestRow key={request.id} projectId={projectId} request={request} />
            ))}
          </ul>
        )}
      </div>
      {canAsk && (
        <SolicitudesModal
          projectId={projectId}
          projectCode={projectCode}
          open={open}
          onClose={() => setOpen(false)}
        />
      )}
    </section>
  );
}

function Row({
  title,
  meta,
  body,
  status,
  children,
}: {
  title: string;
  meta: string;
  body: string;
  status: keyof typeof STATUS_BADGE;
  children?: React.ReactNode;
}) {
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 text-sm">
          <p className="font-semibold text-ink">{title}</p>
          <p className="text-caption text-muted">{meta}</p>
          <p className="mt-1 text-ink-soft">{body}</p>
        </div>
        <StatusBadge
          size="sm"
          tone={STATUS_BADGE[status].tone}
          label={STATUS_BADGE[status].label}
        />
      </div>
      {children}
    </li>
  );
}

function ProposalRow({
  projectId,
  proposal,
  canDecide,
}: {
  projectId: string;
  proposal: ChangeProposal;
  canDecide: boolean;
}) {
  const toast = useToast();
  const withdraw = useWithdrawProposal(projectId);
  const pending = proposal.status === "enviada";
  return (
    <Row
      title="Propuesta de cambio"
      meta={`${ROLE_LABEL[proposal.proposer_role]} · ${DAY.format(new Date(proposal.created_at))} · La decide Arquitectura${
        proposal.decision_note ? ` · ${proposal.decision_note}` : ""
      }${proposal.modification_id ? " · Abrió una modificación" : ""}`}
      body={proposal.description}
      status={proposal.status}
    >
      {pending && canDecide && (
        <DecisionControls projectId={projectId} id={proposal.id} kind="propuesta" />
      )}
      {pending && proposal.mine && (
        <Button
          size="sm"
          variant="ghost"
          className="mt-2"
          disabled={withdraw.isPending}
          onClick={() =>
            void withdraw.mutateAsync(proposal.id).then(
              () => toast.show({ tone: "success", title: "Propuesta retirada" }),
              (error: unknown) =>
                toast.show({
                  tone: "error",
                  title: "No fue posible",
                  description: errorMessage(error),
                }),
            )
          }
        >
          Retirar la propuesta
        </Button>
      )}
    </Row>
  );
}

function RequestRow({ projectId, request }: { projectId: string; request: ProjectRequest }) {
  const toast = useToast();
  const cancel = useCancelRequest(projectId);
  const pending = request.status === "enviada";
  const when = [
    request.date_from && day(request.date_from),
    request.date_to && `al ${day(request.date_to)}`,
    request.time_from && `de ${request.time_from.slice(0, 5)}`,
    request.time_to && `a ${request.time_to.slice(0, 5)}`,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Row
      title={`${REQUEST_TYPE_LABEL[request.request_type]} · ${request.subject}`}
      meta={[
        ROLE_LABEL[request.requester_role],
        `La decide ${DEPARTMENT_LABEL[request.department]}`,
        when,
        request.scheduled_at && `Reunión: ${MOMENT.format(new Date(request.scheduled_at))}`,
        request.decision_note,
      ]
        .filter(Boolean)
        .join(" · ")}
      body={request.details}
      status={request.status}
    >
      {pending && request.can_decide && (
        <DecisionControls
          projectId={projectId}
          id={request.id}
          kind="solicitud"
          isMeeting={request.request_type === "reunion"}
        />
      )}
      {pending && request.mine && (
        <Button
          size="sm"
          variant="ghost"
          className="mt-2"
          disabled={cancel.isPending}
          onClick={() =>
            void cancel.mutateAsync(request.id).then(
              () => toast.show({ tone: "success", title: "Solicitud cancelada" }),
              (error: unknown) =>
                toast.show({
                  tone: "error",
                  title: "No fue posible",
                  description: errorMessage(error),
                }),
            )
          }
        >
          Cancelar la solicitud
        </Button>
      )}
    </Row>
  );
}
