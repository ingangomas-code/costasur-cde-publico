import type { ControlStatus, Project } from "@cde/shared";
import { useState } from "react";
import { controlStatusOptions, statusNeedsComment } from "../../../features/control/actions";
import { useChangeOperationalStatus } from "../../../features/control/api";
import { useCanManageWorks } from "../../../features/control/permissions";
import { useNotify } from "../../../features/control/useNotify";
import { statusLabel } from "../../../features/portal/labels";
import { SectionTitle } from "../../../features/portal/PageLayout";
import { Button, FormField, Textarea } from "../../../ui";
import { ActionDialog } from "./ActionDialog";

const EFFECTS: Record<ControlStatus, string> = {
  obra_activa: "La obra vuelve a su estado normal y siguen las inspecciones de cumplimiento.",
  critica: "La obra queda marcada como crítica y requiere seguimiento de Control de Obras.",
  paralizada: "La obra queda paralizada hasta que Control de Obras la reactive.",
  finalizada: "La obra pasa a la fase de cierre para la inspección final.",
};

/**
 * Estado operativo de la obra que inspecciona Control de Obras: obra activa, crítica,
 * paralizada o finalizada. Sin porcentajes: el CDE verifica cumplimiento, no avance.
 */
export function OperationalStatusPanel({ project }: { project: Project }) {
  const change = useChangeOperationalStatus(project.id);
  const canManage = useCanManageWorks();
  const notify = useNotify();
  const [target, setTarget] = useState<ControlStatus | null>(null);
  const [comment, setComment] = useState("");
  const options = canManage ? controlStatusOptions(project) : [];

  const close = () => {
    setTarget(null);
    setComment("");
  };
  const confirm = () => {
    if (!target) return;
    change.mutate(
      { status: target, comment: comment.trim() || undefined },
      {
        onSuccess: () => {
          notify.success(`Estado operativo: ${statusLabel(target)}.`, project.project_code);
          close();
        },
        onError: (error) => notify.error(error, "No fue posible cambiar el estado"),
      },
    );
  };

  return (
    <section className="rounded-panel bg-canvas-sunken p-6">
      <SectionTitle eyebrow="Inspección normativa" title="Estado operativo" />
      <p className="mt-3 font-display text-2xl font-semibold text-ink">
        {statusLabel(project.operational_status)}
      </p>
      <p className="mt-2 text-sm leading-6 text-muted">
        Control de Obras verifica en sus visitas que la obra cumpla la normativa: linderos, retiros,
        alturas, NPT, verja y horarios.
      </p>
      {options.length > 0 && (
        <div className="mt-5 flex flex-wrap gap-2">
          {options.map((status) => (
            <Button
              key={status}
              size="sm"
              variant={status === "critica" || status === "paralizada" ? "danger" : "secondary"}
              onClick={() => setTarget(status)}
            >
              {statusLabel(status)}
            </Button>
          ))}
        </div>
      )}
      {canManage && options.length === 0 && (
        <p className="mt-4 text-sm text-muted">
          El estado operativo solo se gestiona durante la obra activa o el cierre.
        </p>
      )}
      <ActionDialog
        open={target !== null}
        title={target ? `Marcar como ${statusLabel(target).toLowerCase()}` : ""}
        description={target ? EFFECTS[target] : undefined}
        confirmLabel="Cambiar estado"
        variant={target === "critica" || target === "paralizada" ? "danger" : "primary"}
        busy={change.isPending}
        invalid={target !== null && statusNeedsComment(target) && !comment.trim()}
        onClose={close}
        onConfirm={confirm}
      >
        <FormField
          label="Motivo"
          required={target !== null && statusNeedsComment(target)}
          hint="Queda en la bitácora de eventos del expediente."
        >
          <Textarea rows={3} value={comment} onChange={(event) => setComment(event.target.value)} />
        </FormField>
      </ActionDialog>
    </section>
  );
}
