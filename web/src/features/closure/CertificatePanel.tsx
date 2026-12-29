import type { ClosureCheckItem, ClosureResult, ClosureStatus } from "@cde/shared";
import { useState } from "react";
import { errorMessage } from "../../lib/api";
import { Button, Icon, Input, Select, StatusBadge, Textarea, useToast } from "../../ui";
import { useIssueCertificate, useSaveVerification, useSignVerification } from "./api";

const RESULT_OPTIONS: { value: ClosureResult; label: string }[] = [
  { value: "conforme", label: "Conforme" },
  { value: "no_conforme", label: "No conforme" },
  { value: "no_aplica", label: "No aplica" },
];
const STATUS_LABEL = {
  borrador: "Borrador",
  no_conforme: "No conforme",
  firmada_inspector: "Firmada por el inspector",
  emitido: "Certificado emitido",
} as const;
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());
const MOMENT = new Intl.DateTimeFormat("es-DO", {
  dateStyle: "long",
  timeZone: "America/Santo_Domingo",
});

/** Enlace de descarga del Certificado de Terminación de Obra (PDF con QR). */
export function CertificateLink({ projectId, number }: { projectId: string; number: string }) {
  return (
    <a
      href={`/api/projects/${projectId}/cierre/certificado.pdf`}
      className="inline-flex items-center gap-2 text-sm font-semibold text-accent-strong hover:underline"
    >
      <Icon name="workspace_premium" size={18} />
      Descargar el Certificado de Terminación {number}
    </a>
  );
}

/**
 * Certificado de Terminación de Obra (0084): Control de Obras verifica 11 puntos comparando la
 * propiedad con lo sometido; firma el inspector y emite el jefe de Control de Obras. Lo que el
 * CDE ya sabe sale precargado. Algo no conforme genera la lista de pendientes y otra ronda.
 */
export function CertificatePanel({
  projectId,
  status,
  readOnly,
}: {
  projectId: string;
  status: ClosureStatus;
  readOnly: boolean;
}) {
  const verification = status.verification;
  const signed = verification?.status === "firmada_inspector";
  return (
    <div className="space-y-4 rounded-panel bg-canvas-sunken p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-ink">Certificado de Terminación de Obra</p>
          <p className="text-sm text-muted">
            Control de Obras compara la propiedad con lo sometido ante Costasur. El expediente se
            archiva al emitir el certificado
            {status.will_become_villa && " y la propiedad pasa de solar a villa"}.
          </p>
        </div>
        {verification && (
          <StatusBadge
            size="sm"
            tone={signed ? "success" : verification.status === "no_conforme" ? "warning" : "info"}
            label={`Ronda ${verification.round} · ${STATUS_LABEL[verification.status]}`}
          />
        )}
      </div>

      {status.rounds.length > 0 && (
        <div className="rounded-panel bg-warning-soft px-4 py-3 text-sm text-warning">
          {status.rounds.map((round) => (
            <p key={round.round}>
              Ronda {round.round} no conforme: {(round.pending ?? []).join("; ")}.
            </p>
          ))}
        </div>
      )}

      {signed ? (
        <SignedSummary projectId={projectId} status={status} />
      ) : status.can_verify && !readOnly ? (
        <VerificationForm projectId={projectId} status={status} />
      ) : (
        <Checklist items={status.checklist} />
      )}
    </div>
  );
}

function Checklist({ items }: { items: ClosureCheckItem[] }) {
  return (
    <ol className="space-y-1.5 text-sm" aria-label="Puntos de la verificación de cierre">
      {items.map((item, index) => (
        <li key={item.key} className="flex items-start justify-between gap-3">
          <span className="min-w-0 text-ink">
            {index + 1}. {item.label}
          </span>
          <span className="shrink-0 text-caption text-muted">
            {item.result ? RESULT_OPTIONS.find((o) => o.value === item.result)?.label : "Pendiente"}
          </span>
        </li>
      ))}
    </ol>
  );
}

function SignedSummary({ projectId, status }: { projectId: string; status: ClosureStatus }) {
  const toast = useToast();
  const issue = useIssueCertificate(projectId);
  const [note, setNote] = useState("");
  const v = status.verification!;
  return (
    <div className="space-y-3">
      <Checklist items={status.checklist} />
      <p className="text-sm text-ink">
        Firmó el inspector {v.inspector_name ?? "—"}
        {v.inspector_signed_at && ` el ${MOMENT.format(new Date(v.inspector_signed_at))}`}. Falta la
        firma del jefe de Control de Obras.
      </p>
      {status.can_issue && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="Nota del certificado"
            placeholder="Nota (opcional)"
            value={note}
            maxLength={1000}
            onChange={(e) => setNote(e.target.value)}
            className="min-w-0 flex-1"
          />
          <Button
            size="sm"
            variant="confirm"
            icon="workspace_premium"
            disabled={issue.isPending}
            onClick={() =>
              void issue.mutateAsync(note).then(
                (s) =>
                  toast.show({
                    tone: "success",
                    title: "Certificado emitido",
                    description: `${s.certificate?.number ?? ""}: el expediente quedó archivado.`,
                  }),
                (error: unknown) =>
                  toast.show({
                    tone: "error",
                    title: "No fue posible emitirlo",
                    description: errorMessage(error),
                  }),
              )
            }
          >
            Firmar y emitir el certificado
          </Button>
        </div>
      )}
    </div>
  );
}

function VerificationForm({ projectId, status }: { projectId: string; status: ClosureStatus }) {
  const toast = useToast();
  const save = useSaveVerification(projectId);
  const sign = useSignVerification(projectId);
  const draft = status.verification?.status === "borrador" ? status.verification : null;
  const [items, setItems] = useState(() =>
    status.checklist.map((item) => ({ key: item.key, result: item.result, note: item.note ?? "" })),
  );
  const [on, setOn] = useState(draft?.inspected_on ?? today());
  const [note, setNote] = useState(draft?.general_note ?? "");
  const answered = items.every((item) => item.result);
  const failing = items.filter((item) => item.result === "no_conforme").length;
  const set = (key: string, patch: Partial<(typeof items)[number]>) =>
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  const payload = () => ({
    inspectedOn: on || undefined,
    note: note || undefined,
    items: items.map((item) => ({
      key: item.key,
      result: item.result,
      note: item.note || undefined,
    })),
  });
  const fail = (title: string) => (error: unknown) =>
    toast.show({ tone: "error", title, description: errorMessage(error) });

  return (
    <form
      aria-label="Verificación de cierre"
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        void save
          .mutateAsync(payload())
          .then(() => sign.mutateAsync())
          .then(
            (s) =>
              toast.show({
                tone: s.verification?.status === "no_conforme" ? "info" : "success",
                title:
                  s.verification?.status === "no_conforme"
                    ? "Verificación no conforme: se avisó a quien tramita"
                    : "Verificación firmada: falta el jefe de Control de Obras",
              }),
            fail("No fue posible firmar"),
          );
      }}
    >
      <ol className="divide-y divide-line">
        {status.checklist.map((point, index) => {
          const item = items.find((i) => i.key === point.key)!;
          return (
            <li key={point.key} className="grid items-start gap-2 py-2.5 md:grid-cols-[1fr_11rem]">
              <div className="min-w-0 text-sm">
                <p className="text-ink">
                  {index + 1}. {point.label}
                </p>
                <p className="text-caption text-muted">
                  {point.source}
                  {point.prefilled && " · precargado por el CDE"}
                </p>
                <Input
                  aria-label={`Observación: ${point.label}`}
                  placeholder={
                    item.result === "no_conforme" ? "Qué falta (recomendado)" : "Observación"
                  }
                  value={item.note}
                  maxLength={1000}
                  onChange={(e) => set(point.key, { note: e.target.value })}
                  className="mt-1.5"
                />
              </div>
              <Select
                aria-label={`Resultado: ${point.label}`}
                placeholder="Elegir…"
                value={item.result ?? ""}
                onChange={(e) =>
                  set(point.key, { result: (e.target.value || null) as ClosureResult | null })
                }
                options={RESULT_OPTIONS}
              />
            </li>
          );
        })}
      </ol>
      <div className="grid gap-3 md:grid-cols-[12rem_1fr]">
        <Input
          type="date"
          aria-label="Fecha de la revisión final"
          max={today()}
          value={on}
          onChange={(e) => setOn(e.target.value)}
        />
        <Textarea
          aria-label="Observaciones generales"
          placeholder="Observaciones generales (opcional)"
          rows={2}
          maxLength={2000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={save.isPending}
          onClick={() =>
            void save
              .mutateAsync(payload())
              .then(
                () => toast.show({ tone: "success", title: "Verificación guardada" }),
                fail("No fue posible guardar"),
              )
          }
        >
          Guardar borrador
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={!answered || !on || save.isPending || sign.isPending}
        >
          {failing ? `Firmar con ${failing} no conforme` : "Firmar como inspector"}
        </Button>
        {!answered && (
          <span className="text-caption text-muted">Responda los 11 puntos para firmar.</span>
        )}
      </div>
    </form>
  );
}
