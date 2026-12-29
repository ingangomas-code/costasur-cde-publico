import { MAJOR_TYPES, type MajorType } from "@cde/shared";
import { useState } from "react";
import { errorMessage } from "../../lib/api";
import { Button, FormField, Select, Textarea, useToast } from "../../ui";
import { PROJECT_TYPE_LABELS } from "../projects/labels";
import { useEscalateToMajor } from "./api";

/**
 * Mantenimiento → trámite mayor (R3.4): antes de ampliar el alcance. El expediente vuelve a
 * anteproyecto (Comité, Directorio, planos y un nuevo Registro de Obra); la licencia de
 * mantenimiento sigue valiendo para su alcance.
 */
export function EscalateForm({
  projectId,
  halted = false,
}: {
  projectId: string;
  halted?: boolean;
}) {
  const toast = useToast();
  const escalate = useEscalateToMajor(projectId);
  const [asking, setAsking] = useState(false);
  const [type, setType] = useState<MajorType>("remodelacion");
  const [reason, setReason] = useState("");

  if (!asking) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          ¿El trabajo va a más que mantenimiento? Antes de ampliar el alcance, cambie el trámite a
          uno mayor.
        </p>
        <Button variant="secondary" size="sm" onClick={() => setAsking(true)}>
          Cambiar a trámite mayor
        </Button>
      </div>
    );
  }
  return (
    <form
      aria-label="Cambiar a trámite mayor"
      className="space-y-3 rounded-panel bg-canvas-sunken p-4"
      onSubmit={(event) => {
        event.preventDefault();
        void escalate.mutateAsync({ projectType: type, reason }).then(
          () =>
            toast.show({
              tone: "success",
              title: "El expediente pasó a trámite mayor",
              description:
                "Vuelve a anteproyecto. Si su profesional tramita, revise que la autorización cubra el anteproyecto.",
            }),
          (error: unknown) =>
            toast.show({
              tone: "error",
              title: "No fue posible cambiar el trámite",
              description: errorMessage(error),
            }),
        );
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[14rem_1fr]">
        <FormField label="Nuevo tipo de trámite" required>
          <Select
            value={type}
            onChange={(e) => setType(e.target.value as MajorType)}
            options={MAJOR_TYPES.map((value) => ({ value, label: PROJECT_TYPE_LABELS[value] }))}
          />
        </FormField>
        <FormField label="Motivo" required>
          <Textarea
            rows={2}
            maxLength={2000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </FormField>
      </div>
      <p className="text-caption text-muted">
        El expediente vuelve a anteproyecto: Formulario de Entrega, Comité de Diseño, Directorio,
        planos técnicos y un nuevo Registro de Obra.{" "}
        {halted
          ? "Mientras tanto la obra sigue paralizada: no se trabaja hasta tener la nueva licencia."
          : "La licencia de mantenimiento sigue para su alcance."}
      </p>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={reason.trim().length < 5 || escalate.isPending}>
          Cambiar a trámite mayor
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(false)}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
