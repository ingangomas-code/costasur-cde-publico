import type { SurveyPoint } from "@cde/shared";
import { useState } from "react";
import { Button, StatusBadge } from "../../ui";
import {
  deadlineText,
  formatDay,
  RESULT_LABELS,
  SURVEY_STATE,
  surveyStateForReader,
  todayInSantoDomingo,
  type SurveyAudience,
} from "./labels";
import { EscalateForm, ProceedForm, RequestForm, ResultForm, ScheduleForm } from "./SurveyForms";

type Action = "solicitar" | "escalar" | "programar" | "reprogramar" | "resultado" | "autorizar";

const ACTION_LABELS: Record<Action, string> = {
  solicitar: "Solicitar",
  escalar: "Pedir autorización",
  programar: "Programar",
  reprogramar: "Reprogramar",
  resultado: "Registrar resultado",
  autorizar: "Autorizar a proceder",
};

/** La acción que le toca a quien mira, según el estado del punto. */
function actionFor(point: SurveyPoint, audience: SurveyAudience): Action | null {
  const s = point.state;
  if (audience === "contratista") {
    if (s === "pendiente" || s === "no_conforme") return "solicitar";
    if (s === "sin_confirmar") return "escalar";
  }
  if (audience === "mensura") {
    if (s === "solicitada" || s === "sin_confirmar" || s === "escalada") return "programar";
    if (s === "programada") {
      // El día de la inspección (o después) se registra el resultado; antes, se puede mover.
      return (point.request?.scheduled_on ?? "") <= todayInSantoDomingo()
        ? "resultado"
        : "reprogramar";
    }
  }
  if (audience === "control" && s === "escalada") return "autorizar";
  return null;
}

/** Línea de detalle del estado: fechas, plazo, avisos y resultado. */
function detailOf(point: SurveyPoint, audience: SurveyAudience): string[] {
  const r = point.request;
  if (!r) return [];
  const lines: string[] = [];
  // El propietario ve la fecha y el resultado, no la coordinación interna.
  if (audience === "lectura") {
    if (r.status === "programada" && r.scheduled_on)
      lines.push(`Programada para el ${formatDay(r.scheduled_on)}`);
    if (r.result) lines.push(RESULT_LABELS[r.result]);
    return lines;
  }
  if (r.status === "solicitada") {
    lines.push(
      `Pedida para el ${formatDay(r.requested_for)} · Mensura confirma antes del ${formatDay(r.response_due)} (${deadlineText(r.business_days_left)})`,
    );
    if (r.short_notice) lines.push("Solicitada con menos de 10 días hábiles de antelación.");
  }
  if (r.status === "programada" && r.scheduled_on) {
    lines.push(
      `Programada para el ${formatDay(r.scheduled_on)}${r.extraordinary ? " (inspección extraordinaria)" : ""}`,
    );
  }
  if (r.result) {
    lines.push(`${RESULT_LABELS[r.result]}${r.findings ? `: ${r.findings}` : ""}`);
  }
  if (r.escalated_at && r.status === "solicitada") {
    lines.push(
      `Autorización para proceder pedida${r.escalation_note ? `: ${r.escalation_note}` : ""}`,
    );
  }
  if (r.proceed_note) lines.push(`Autorizado por Control de Obras: ${r.proceed_note}`);
  return lines;
}

export function SurveyPointRow({
  projectId,
  point,
  audience,
  earliest,
}: {
  projectId: string;
  point: SurveyPoint;
  audience: SurveyAudience;
  earliest: string;
}) {
  const [open, setOpen] = useState(false);
  const action = actionFor(point, audience);
  const tone =
    audience === "lectura" ? surveyStateForReader(point.state) : SURVEY_STATE[point.state];
  // Al cambiar de estado o de fecha programada, el formulario abierto ya no corresponde: se cierra.
  const version = `${point.state}|${point.request?.scheduled_on ?? ""}`;
  const [seen, setSeen] = useState(version);
  if (seen !== version) {
    setSeen(version);
    setOpen(false);
  }

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-ink">{point.name}</p>
          <p className="text-caption text-muted">{point.source}</p>
          {detailOf(point, audience).map((line) => (
            <p key={line} className="mt-1 text-caption text-muted">
              {line}
            </p>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge size="sm" tone={tone.tone} icon={tone.icon} label={tone.label} />
          {action && (
            <Button
              size="sm"
              variant={open ? "ghost" : "secondary"}
              aria-expanded={open}
              aria-label={`${ACTION_LABELS[action]}: ${point.name}`}
              onClick={() => setOpen((v) => !v)}
            >
              {open ? "Cancelar" : ACTION_LABELS[action]}
            </Button>
          )}
        </div>
      </div>
      {open && action === "solicitar" && (
        <RequestForm projectId={projectId} point={point} earliest={earliest} />
      )}
      {open && action === "escalar" && <EscalateForm projectId={projectId} point={point} />}
      {open && (action === "programar" || action === "reprogramar") && (
        <ScheduleForm projectId={projectId} point={point} />
      )}
      {open && action === "resultado" && <ResultForm projectId={projectId} point={point} />}
      {open && action === "autorizar" && <ProceedForm projectId={projectId} point={point} />}
    </li>
  );
}
