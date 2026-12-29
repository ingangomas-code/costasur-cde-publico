import type { ClosureStatus } from "@cde/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { errorMessage } from "../../lib/api";
import { Button, ErrorState, Input, Select, SkeletonText, StatusBadge, useToast } from "../../ui";
import { DocumentUploadButton } from "../documents";
import { SectionTitle } from "../portal/PageLayout";
import { CheckRow } from "../works-registration/CheckRow";
import { closureKey, useClosure, useDebrisInspection, useRequestClosure } from "./api";
import { CertificateLink, CertificatePanel } from "./CertificatePanel";

export type ClosureAudience = "contratista" | "control" | "lectura";

const DAY = new Intl.DateTimeFormat("es-DO", { dateStyle: "long", timeZone: "UTC" });
const MOMENT = new Intl.DateTimeFormat("es-DO", {
  dateStyle: "long",
  timeZone: "America/Santo_Domingo",
});
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());

/**
 * Cierre de obra (R4.1, Manual §10): acta de terminación, as built y retiro de escombros; luego
 * Control de Obras verifica la obra y emite el Certificado de Terminación (0084), que archiva el
 * expediente. El activo pasa a villa si era un solar con obra nueva.
 */
export function ClosureCard({
  projectId,
  audience,
}: {
  projectId: string;
  audience: ClosureAudience;
}) {
  const query = useClosure(projectId);
  const status = query.data;
  if (status && !["obra_activa", "cierre"].includes(status.phase) && !status.closed_at) return null;
  if (status?.phase === "obra_activa" && audience !== "contratista") return null;

  return (
    <section
      className="rounded-panel border border-line bg-surface p-6"
      aria-label="Cierre de obra"
    >
      <SectionTitle
        eyebrow="Manual 2026 §10"
        title="Cierre de obra"
        aside={
          status?.closed_at ? (
            <StatusBadge size="sm" tone="success" icon="inventory_2" label="Obra cerrada" />
          ) : status?.phase === "cierre" ? (
            <StatusBadge
              size="sm"
              tone={status.missing.length ? "warning" : "success"}
              label={
                status.missing.length ? `Faltan ${status.missing.length}` : "Listo para cerrar"
              }
            />
          ) : undefined
        }
      />
      <div className="mt-4 space-y-4">
        {query.isLoading ? (
          <SkeletonText lines={3} />
        ) : query.error || !status ? (
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        ) : status.closed_at ? (
          <div className="space-y-2">
            <p className="text-sm text-ink">
              Cerrada el {MOMENT.format(new Date(status.closed_at))}.
              {status.status_changed && " La propiedad pasó de solar a villa."}
              {status.close_note && ` ${status.close_note}`}
            </p>
            {status.certificate && (
              <CertificateLink projectId={projectId} number={status.certificate.number} />
            )}
          </div>
        ) : status.phase === "obra_activa" ? (
          <RequestClosure projectId={projectId} />
        ) : (
          <Checklist projectId={projectId} status={status} audience={audience} />
        )}
      </div>
    </section>
  );
}

function RequestClosure({ projectId }: { projectId: string }) {
  const toast = useToast();
  const request = useRequestClosure(projectId);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted">
        ¿Terminó la obra? Pida el cierre: después se suben el acta de terminación y los planos as
        built, y Control de Obras inspecciona el retiro de escombros.
      </p>
      <Button
        variant="secondary"
        size="sm"
        disabled={request.isPending}
        onClick={() =>
          void request.mutateAsync(undefined).then(
            () => toast.show({ tone: "success", title: "Cierre de obra solicitado" }),
            (error: unknown) =>
              toast.show({
                tone: "error",
                title: "No fue posible pedir el cierre",
                description: errorMessage(error),
              }),
          )
        }
      >
        Solicitar cierre de obra
      </Button>
    </div>
  );
}

function Checklist({
  projectId,
  status,
  audience,
}: {
  projectId: string;
  status: ClosureStatus;
  audience: ClosureAudience;
}) {
  const queryClient = useQueryClient();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: closureKey(projectId) });
  const party = audience === "contratista" || audience === "control";
  const has = (item: string) => !status.missing.includes(item);
  const others = status.missing.filter(
    (m) =>
      m !== "Acta de terminación" &&
      m !== "Planos as built (exteriores y equipos)" &&
      m !== "Inspección de retiro de escombros y provisionales",
  );

  return (
    <>
      <ul className="divide-y divide-line" aria-label="Requisitos del cierre">
        <CheckRow
          done={has("Acta de terminación")}
          title="Acta de terminación"
          action={
            party && (
              <DocumentUploadButton
                projectId={projectId}
                category="acta_terminacion"
                fixedTitle="Acta de terminación"
                label={has("Acta de terminación") ? "Subir otra versión" : "Subir acta"}
                onUploaded={refresh}
              />
            )
          }
        />
        {status.needs_as_built && (
          <CheckRow
            done={has("Planos as built (exteriores y equipos)")}
            title="Planos as built (exteriores y equipos)"
            action={
              party && (
                <DocumentUploadButton
                  projectId={projectId}
                  category="as_built"
                  fixedTitle="Planos as built"
                  label="Subir as built"
                  onUploaded={refresh}
                />
              )
            }
          />
        )}
        <CheckRow
          done={Boolean(status.debris_checked_on)}
          title="Retiro total de escombros y provisionales"
          detail={
            status.debris_checked_on
              ? `Inspeccionado el ${DAY.format(new Date(`${status.debris_checked_on}T00:00:00Z`))}${status.debris_note ? ` · ${status.debris_note}` : ""}`
              : "Lo inspecciona Control de Obras."
          }
        >
          {audience === "control" && !status.debris_checked_on && (
            <DebrisForm projectId={projectId} />
          )}
        </CheckRow>
      </ul>
      {others.length > 0 && (
        <div className="rounded-panel bg-canvas-sunken px-4 py-3 text-sm">
          <p className="font-semibold text-ink">También falta</p>
          <ul
            className="mt-1 list-disc space-y-0.5 pl-5 text-muted"
            aria-label="Otros pendientes del cierre"
          >
            {others.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      <CertificatePanel projectId={projectId} status={status} readOnly={audience !== "control"} />
    </>
  );
}

function DebrisForm({ projectId }: { projectId: string }) {
  const toast = useToast();
  const record = useDebrisInspection(projectId);
  const [on, setOn] = useState(today());
  const [result, setResult] = useState<"conforme" | "no_conforme">("conforme");
  const [note, setNote] = useState("");
  const needsNote = result === "no_conforme" && note.trim().length < 5;
  return (
    <form
      aria-label="Registrar inspección de escombros"
      className="mt-2 flex flex-wrap items-end gap-2 pl-7"
      onSubmit={(event) => {
        event.preventDefault();
        void record.mutateAsync({ on, result, note: note || undefined }).then(
          () =>
            toast.show({
              tone: result === "conforme" ? "success" : "info",
              title:
                result === "conforme"
                  ? "Inspección de escombros registrada"
                  : "Inspección no conforme: se avisó al contratista",
            }),
          (error: unknown) =>
            toast.show({
              tone: "error",
              title: "No fue posible",
              description: errorMessage(error),
            }),
        );
      }}
    >
      <Input
        type="date"
        aria-label="Fecha de la inspección de escombros"
        max={today()}
        value={on}
        onChange={(e) => setOn(e.target.value)}
      />
      <Select
        aria-label="Resultado de la inspección de escombros"
        value={result}
        onChange={(e) => setResult(e.target.value as "conforme" | "no_conforme")}
        options={[
          { value: "conforme", label: "Conforme" },
          { value: "no_conforme", label: "No conforme" },
        ]}
      />
      <Input
        aria-label="Nota de la inspección de escombros"
        placeholder={
          result === "no_conforme" ? "Qué falta retirar (obligatorio)" : "Nota (opcional)"
        }
        value={note}
        maxLength={1000}
        onChange={(e) => setNote(e.target.value)}
        className="min-w-0 flex-1"
      />
      <Button
        type="submit"
        size="sm"
        disabled={!on || on > today() || needsNote || record.isPending}
      >
        Registrar
      </Button>
    </form>
  );
}
