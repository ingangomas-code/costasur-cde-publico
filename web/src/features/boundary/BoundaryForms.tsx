import type { AnnexDecision, BoundaryEvaluation, BoundaryLimitKind } from "@cde/shared";
import { useState, type FormEvent } from "react";
import { errorMessage } from "../../lib/api";
import { Button, FormField, Input, Select, Textarea, useToast } from "../../ui";
import { useBoundaryAction, type BoundaryAction } from "./api";
import { LIMIT_KIND } from "./labels";

/** Ejecuta un paso con su aviso de éxito o de error. */
function useRun(projectId: string) {
  const toast = useToast();
  const action = useBoundaryAction(projectId);
  const run = (input: BoundaryAction, title: string, after?: () => void) =>
    void action.mutateAsync(input).then(
      () => {
        toast.show({ tone: "success", title });
        after?.();
      },
      (error: unknown) =>
        toast.show({
          tone: "error",
          title: "No fue posible completar el paso",
          description: errorMessage(error),
        }),
    );
  return { run, busy: action.isPending };
}

const submit = (fn: () => void) => (event: FormEvent) => {
  event.preventDefault();
  fn();
};

export function RequestForm({ projectId, again = false }: { projectId: string; again?: boolean }) {
  const { run, busy } = useRun(projectId);
  const [note, setNote] = useState("");
  return (
    <form
      aria-label="Solicitar validación de límites"
      className="flex flex-wrap items-center gap-2"
      onSubmit={submit(() =>
        run({ kind: "request", note: note || undefined }, "Validación de límites solicitada", () =>
          setNote(""),
        ),
      )}
    >
      <Input
        aria-label="Qué se quiere hacer cerca del límite"
        placeholder="Qué se quiere hacer cerca del límite (opcional)"
        value={note}
        maxLength={2000}
        onChange={(e) => setNote(e.target.value)}
        className="min-w-0 flex-1"
      />
      <Button type="submit" size="sm" disabled={busy}>
        {again ? "Solicitar otra validación" : "Solicitar validación"}
      </Button>
    </form>
  );
}

export function LimitForm({
  projectId,
  id,
  villaPoint,
}: {
  projectId: string;
  id: string;
  villaPoint: boolean;
}) {
  const { run, busy } = useRun(projectId);
  const kinds: BoundaryLimitKind[] = villaPoint ? ["huella", "recuadro"] : ["linderos"];
  const [kind, setKind] = useState<BoundaryLimitKind>(kinds[0]!);
  const [note, setNote] = useState("");
  return (
    <form
      aria-label="Confirmar el límite del título"
      className="grid gap-3 sm:grid-cols-[minmax(0,14rem)_1fr_auto] sm:items-end"
      onSubmit={submit(() =>
        run({ kind: "limit", id, limit: kind, note: note || undefined }, "Límite confirmado"),
      )}
    >
      <FormField label="Límite">
        <Select
          value={kind}
          onChange={(e) => setKind(e.target.value as BoundaryLimitKind)}
          options={kinds.map((k) => ({ value: k, label: LIMIT_KIND[k] }))}
        />
      </FormField>
      <FormField label="Observaciones de Mensura">
        <Input value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
      </FormField>
      <Button type="submit" size="sm" disabled={busy}>
        Confirmar límite
      </Button>
    </form>
  );
}

export function ProposalForm({
  projectId,
  id,
  ready,
}: {
  projectId: string;
  id: string;
  ready: boolean;
}) {
  const { run, busy } = useRun(projectId);
  const [outside, setOutside] = useState("");
  const [description, setDescription] = useState("");
  const isOutside = outside === "si";
  const valid = ready && outside !== "" && (!isOutside || description.trim().length >= 5);
  return (
    <form
      aria-label="Someter la propuesta de límites"
      className="space-y-3"
      onSubmit={submit(() =>
        run(
          {
            kind: "proposal",
            id,
            outside: isOutside,
            description: description || undefined,
          },
          "Propuesta sometida a Costasur",
        ),
      )}
    >
      <FormField label="¿Algo de lo propuesto queda fuera del límite?" required>
        <Select
          value={outside}
          placeholder="Elija"
          onChange={(e) => setOutside(e.target.value)}
          options={[
            { value: "no", label: "No, todo queda dentro" },
            { value: "si", label: "Sí, hay intervención fuera" },
          ]}
        />
      </FormField>
      {isOutside && (
        <FormField label="Qué queda fuera del límite" required>
          <Textarea
            rows={2}
            maxLength={4000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </FormField>
      )}
      <Button type="submit" size="sm" disabled={!valid || busy}>
        Someter propuesta
      </Button>
    </form>
  );
}

export function EvaluationForm({
  projectId,
  id,
  outside,
}: {
  projectId: string;
  id: string;
  outside: boolean;
}) {
  const { run, busy } = useRun(projectId);
  const [note, setNote] = useState("");
  const act = (decision: BoundaryEvaluation, title: string) =>
    run({ kind: "evaluation", id, decision, note: note || undefined }, title, () => setNote(""));
  const explained = note.trim().length >= 5;
  return (
    <div role="group" aria-label="Evaluar la propuesta de límites" className="space-y-3">
      <FormField
        label="Nota de Arquitectura"
        hint="Obligatoria para pedir ajustes o pasar a área anexa."
      >
        <Textarea
          rows={2}
          maxLength={2000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </FormField>
      <div className="flex flex-wrap gap-2">
        {!outside && (
          <Button size="sm" disabled={busy} onClick={() => act("procede", "Límites confirmados")}>
            Procede: confirmar por escrito
          </Button>
        )}
        <Button
          size="sm"
          variant="secondary"
          disabled={!explained || busy}
          onClick={() => act("ajustes", "Se pidieron ajustes")}
        >
          Pedir ajustes
        </Button>
        {outside && (
          <Button
            size="sm"
            variant="secondary"
            disabled={!explained || busy}
            onClick={() => act("area_anexa", "Pasó al Directorio")}
          >
            Evaluar área anexa
          </Button>
        )}
      </div>
    </div>
  );
}

export function AnnexForm({ projectId, id }: { projectId: string; id: string }) {
  const { run, busy } = useRun(projectId);
  const [note, setNote] = useState("");
  const [area, setArea] = useState("");
  const act = (decision: AnnexDecision, title: string) =>
    run(
      {
        kind: "annex",
        id,
        decision,
        areaM2: decision === "aprobada" ? Number(area) : undefined,
        note,
      },
      title,
    );
  const explained = note.trim().length >= 5;
  return (
    <div role="group" aria-label="Decidir el área anexa" className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,10rem)_1fr]">
        <FormField label="Área anexa (m²)" hint="Si se aprueba.">
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            value={area}
            onChange={(e) => setArea(e.target.value)}
          />
        </FormField>
        <FormField label="Nota del Directorio" required>
          <Input value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
        </FormField>
      </div>
      <p className="text-caption text-muted">
        La venta del área, si procede, se gestiona fuera del CDE: aquí queda la decisión.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="confirm"
          disabled={!explained || !(Number(area) > 0) || busy}
          onClick={() => act("aprobada", "Área anexa aprobada")}
        >
          Aprobar área anexa
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={!explained || busy}
          onClick={() => act("no_posible", "Área anexa no posible")}
        >
          No es posible
        </Button>
      </div>
    </div>
  );
}

export function WithdrawButton({ projectId, id }: { projectId: string; id: string }) {
  const { run, busy } = useRun(projectId);
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={busy}
      onClick={() => run({ kind: "withdraw", id }, "Validación retirada")}
    >
      Retirar la solicitud
    </Button>
  );
}
