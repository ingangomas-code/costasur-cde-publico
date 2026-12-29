import type { ProjectPhase } from "@cde/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, errorMessage } from "../../lib/api";
import { ConfirmButton, Textarea, useToast } from "../../ui";
import { projectKeys } from "../projects/api";

/** Fases en las que el propietario puede desistir (antes del inicio de obra; 0078). */
const BEFORE_WORKS: ProjectPhase[] = [
  "autorizacion_inicial",
  "anteproyecto",
  "revision_tecnica",
  "directorio",
  "planos_tecnicos",
];

export function canWithdraw(phase: ProjectPhase) {
  return BEFORE_WORKS.includes(phase);
}

/**
 * «Desistir del trámite»: para un trámite abierto por error o que ya no se hará. Queda archivado
 * con su motivo (nada se borra) y el solar queda libre para abrir el trámite correcto.
 */
export function WithdrawProjectCard({ projectId, code }: { projectId: string; code: string }) {
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const withdraw = useMutation({
    mutationFn: () => api.post(`/api/projects/${projectId}/desistir`, { reason: reason.trim() }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: projectKeys.all }),
  });

  return (
    <section
      aria-label="Desistir del trámite"
      className="rounded-panel border border-line bg-surface p-6"
    >
      <h3 className="font-semibold text-ink">¿Abrió este trámite por error o ya no lo hará?</h3>
      <p className="mt-1 text-sm text-muted">
        Puede desistir antes del inicio de obra. El expediente {code} queda archivado con su motivo
        y el solar queda libre para el trámite correcto.
      </p>
      <div className="mt-3">
        <ConfirmButton
          variant="secondary"
          confirmVariant="danger"
          title={`¿Desistir del trámite ${code}?`}
          description="El expediente se archiva y sus documentos en revisión salen de la cola de Costasur. No se puede deshacer: para retomarlo habrá que abrir otro trámite."
          confirmLabel="Desistir"
          canConfirm={reason.trim().length >= 5}
          pending={withdraw.isPending}
          body={
            <Textarea
              aria-label="Motivo"
              rows={3}
              maxLength={1000}
              placeholder="Motivo (por ejemplo: lo abrí por error)"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          }
          onConfirm={() =>
            withdraw.mutateAsync().then(
              () => {
                toast.show({ tone: "success", title: `Desistió del trámite ${code}` });
                navigate("/propietario/mis-propiedades");
              },
              (error: unknown) => {
                toast.show({
                  tone: "error",
                  title: "No fue posible desistir",
                  description: errorMessage(error),
                });
                throw error;
              },
            )
          }
        >
          Desistir del trámite
        </ConfirmButton>
      </div>
    </section>
  );
}
