import type { SurveyPoint, SurveyResult } from "@cde/shared";
import { useState, type FormEvent, type ReactNode } from "react";
import { errorMessage } from "../../lib/api";
import { Button, FormField, Input, Select, Textarea, useToast } from "../../ui";
import {
  useAuthorizeProceed,
  useEscalateSurvey,
  useRequestSurvey,
  useRescheduleSurvey,
  useScheduleSurvey,
  useSurveyResult,
} from "./api";
import { formatDay, RESULT_LABELS, todayInSantoDomingo } from "./labels";

interface FormProps {
  projectId: string;
  point: SurveyPoint;
}

/** Ejecuta la acción con aviso de éxito o de error (aunque el formulario desaparezca). */
function useRun() {
  const toast = useToast();
  return (promise: Promise<unknown>, success: string, failure: string) =>
    void promise.then(
      () => toast.show({ tone: "success", title: success }),
      (error: unknown) =>
        toast.show({ tone: "error", title: failure, description: errorMessage(error) }),
    );
}

function Shell({
  label,
  onSubmit,
  children,
}: {
  label: string;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <form
      aria-label={label}
      className="mt-3 space-y-3 rounded-panel bg-canvas-sunken p-4"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      {children}
    </form>
  );
}

/** Contratista: solicitar la inspección (10 días hábiles de antelación; con menos, aviso). */
export function RequestForm({ projectId, point, earliest }: FormProps & { earliest: string }) {
  const run = useRun();
  const request = useRequestSurvey(projectId);
  const [date, setDate] = useState(earliest);
  const [details, setDetails] = useState("");
  const tomorrow = new Date(`${todayInSantoDomingo()}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const min = tomorrow.toISOString().slice(0, 10);
  const short = date !== "" && date < earliest;

  return (
    <Shell
      label={`Solicitar inspección: ${point.name}`}
      onSubmit={() =>
        run(
          request.mutateAsync({ checkpoint: point.checkpoint_key, requestedFor: date, details }),
          "Inspección de mensura solicitada",
          "No fue posible solicitar la inspección",
        )
      }
    >
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <FormField label="Fecha deseada" required>
          <Input type="date" min={min} value={date} onChange={(e) => setDate(e.target.value)} />
        </FormField>
        <FormField
          label="Qué se verifica"
          required
          hint="Detalles del trabajo; las fotos o planos se suben a Documentos."
        >
          <Textarea
            rows={2}
            maxLength={2000}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
          />
        </FormField>
      </div>
      {short && (
        <p role="status" className="rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning">
          Con menos de 10 días hábiles de antelación (antes del {formatDay(earliest)}): se puede
          solicitar, pero Mensura puede no llegar a tiempo.
        </p>
      )}
      <Button
        type="submit"
        size="sm"
        disabled={!date || details.trim().length < 5 || request.isPending}
      >
        Solicitar inspección
      </Button>
    </Shell>
  );
}

/** Contratista: sin confirmación en el plazo, pedir la autorización para proceder. */
export function EscalateForm({ projectId, point }: FormProps) {
  const run = useRun();
  const escalate = useEscalateSurvey(projectId);
  const [note, setNote] = useState("");
  return (
    <Shell
      label={`Pedir autorización para proceder: ${point.name}`}
      onSubmit={() =>
        run(
          escalate.mutateAsync({ id: point.request!.id, note: note || undefined }),
          "Autorización para proceder solicitada a Control de Obras",
          "No fue posible escalar la solicitud",
        )
      }
    >
      <p className="text-caption text-muted">
        Mensura no confirmó en el plazo. Pida a Control de Obras la autorización formal para
        proceder.
      </p>
      <FormField label="Nota (opcional)">
        <Input value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
      </FormField>
      <Button type="submit" size="sm" disabled={escalate.isPending}>
        Pedir autorización para proceder
      </Button>
    </Shell>
  );
}

/** Mensura: confirmar la fecha (crea la inspección y la actividad del calendario). */
export function ScheduleForm({ projectId, point }: FormProps) {
  const run = useRun();
  const schedule = useScheduleSurvey(projectId);
  const reschedule = useRescheduleSurvey(projectId);
  const moving = point.state === "programada";
  const today = todayInSantoDomingo();
  const request = point.request;
  const wanted = (moving ? request?.scheduled_on : request?.requested_for) ?? today;
  const [date, setDate] = useState(wanted < today ? today : wanted);
  const [note, setNote] = useState("");
  const busy = schedule.isPending || reschedule.isPending;
  // Extraordinaria: después de lo que se pidió y del plazo de respuesta de Mensura.
  const limit =
    request && request.requested_for > request.response_due
      ? request.requested_for
      : request?.response_due;
  const sunday = date !== "" && new Date(`${date}T12:00:00Z`).getUTCDay() === 0;
  // Antes de lo que pidió el contratista: la etapa puede no estar lista para verificar.
  const early = Boolean(request?.requested_for && date !== "" && date < request.requested_for);
  const needsAck = sunday || early;
  const [ack, setAck] = useState(false);
  return (
    <Shell
      label={`${moving ? "Reprogramar" : "Programar"} inspección: ${point.name}`}
      onSubmit={() =>
        run(
          moving
            ? reschedule.mutateAsync({
                id: request!.id,
                scheduledOn: date,
                note: note || undefined,
              })
            : schedule.mutateAsync({ id: request!.id, scheduledOn: date }),
          moving ? "Inspección reprogramada" : "Inspección programada",
          moving
            ? "No fue posible reprogramar la inspección"
            : "No fue posible programar la inspección",
        )
      }
    >
      <FormField
        label={moving ? "Nueva fecha de la inspección" : "Fecha de la inspección"}
        required
      >
        <Input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} />
      </FormField>
      {moving && (
        <FormField label="Motivo del cambio">
          <Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </FormField>
      )}
      {limit && date > limit && (
        <p className="text-xs text-warning">
          Después de lo pedido y del plazo ({formatDay(limit)}): queda como inspección
          extraordinaria.
        </p>
      )}
      {needsAck && (
        <div
          role="alert"
          className="rounded-panel border border-warning-line bg-warning-soft px-4 py-3 text-sm text-ink"
        >
          {early && (
            <p>
              El contratista pidió la inspección para el {formatDay(request!.requested_for)}. Antes
              de esa fecha la etapa puede no estar lista.
            </p>
          )}
          {sunday && <p>La fecha elegida es domingo: en Casa de Campo no se trabaja en obra.</p>}
          <label className="mt-2 flex items-center gap-2 font-medium">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
            Lo coordiné con el contratista
          </label>
        </div>
      )}
      <Button
        type="submit"
        size="sm"
        disabled={
          !date ||
          date < today ||
          (moving && date === request?.scheduled_on) ||
          (needsAck && !ack) ||
          busy
        }
      >
        {moving ? "Reprogramar" : "Programar"}
      </Button>
    </Shell>
  );
}

/** Mensura: resultado de la inspección (observaciones obligatorias si no es conforme). */
export function ResultForm({ projectId, point }: FormProps) {
  const run = useRun();
  const record = useSurveyResult(projectId);
  const [result, setResult] = useState<SurveyResult>("conforme");
  const [findings, setFindings] = useState("");
  const needsText = result !== "conforme";
  return (
    <Shell
      label={`Registrar resultado: ${point.name}`}
      onSubmit={() =>
        run(
          record.mutateAsync({ id: point.request!.id, result, findings: findings || undefined }),
          "Resultado registrado",
          "No fue posible registrar el resultado",
        )
      }
    >
      <div className="grid gap-3 sm:grid-cols-[16rem_1fr]">
        <FormField label="Resultado" required>
          <Select
            value={result}
            onChange={(e) => setResult(e.target.value as SurveyResult)}
            options={(Object.keys(RESULT_LABELS) as SurveyResult[]).map((value) => ({
              value,
              label: RESULT_LABELS[value],
            }))}
          />
        </FormField>
        <FormField label="Observaciones" required={needsText}>
          <Textarea
            rows={2}
            maxLength={2000}
            value={findings}
            onChange={(e) => setFindings(e.target.value)}
          />
        </FormField>
      </div>
      <Button
        type="submit"
        size="sm"
        disabled={(needsText && !findings.trim()) || record.isPending}
      >
        Registrar resultado
      </Button>
    </Shell>
  );
}

/** Control de Obras: autorización formal para proceder sin la inspección. */
export function ProceedForm({ projectId, point }: FormProps) {
  const run = useRun();
  const authorize = useAuthorizeProceed(projectId);
  const [note, setNote] = useState("");
  return (
    <Shell
      label={`Autorizar a proceder: ${point.name}`}
      onSubmit={() =>
        run(
          authorize.mutateAsync({ id: point.request!.id, note }),
          "Autorización para proceder registrada",
          "No fue posible autorizar",
        )
      }
    >
      <FormField label="Condiciones de la autorización" required>
        <Input value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
      </FormField>
      <Button type="submit" size="sm" disabled={!note.trim() || authorize.isPending}>
        Autorizar a proceder
      </Button>
    </Shell>
  );
}
