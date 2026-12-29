import { useState } from "react";
import { errorMessage } from "../../lib/api";
import { useSession } from "../../lib/session";
import { Button, Textarea, useToast } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useCreateGovernanceRequest } from "./api";
import { canRequest } from "./requests";

/**
 * «Solicitar intervención de Gobernanza» (0080): el personal de Costasur la pide desde el
 * expediente con el motivo. Gobernanza y Administración reciben aviso con el código; la
 * atienden o la rechazan con su nota en su bandeja de solicitudes.
 */
export function InterventionRequestCard({ projectId }: { projectId: string }) {
  const session = useSession();
  const toast = useToast();
  const create = useCreateGovernanceRequest();
  const [notes, setNotes] = useState("");
  const [sent, setSent] = useState(false);
  if (
    !session.profile ||
    !canRequest({ id: session.profile.id, roleKeys: session.roleKeys }, "intervention")
  )
    return null;

  return (
    <section
      aria-label="Solicitar intervención de Gobernanza"
      className="rounded-panel border border-line bg-surface p-6"
    >
      <SectionTitle eyebrow="Gobernanza" title="Solicitar intervención de Gobernanza" />
      {sent ? (
        <p className="mt-3 text-sm text-success">
          Solicitud enviada. Gobernanza la verá en su bandeja con el código del expediente.
        </p>
      ) : (
        <form
          className="mt-4 space-y-3"
          aria-label="Solicitud de intervención"
          onSubmit={(event) => {
            event.preventDefault();
            void create
              .mutateAsync({ requestType: "intervention", projectId, notes: notes.trim() })
              .then(
                () => {
                  setSent(true);
                  toast.show({ tone: "success", title: "Solicitud enviada a Gobernanza" });
                },
                (error: unknown) =>
                  toast.show({
                    tone: "error",
                    title: "No fue posible enviar la solicitud",
                    description: errorMessage(error),
                  }),
              );
          }}
        >
          <p className="text-sm text-muted">
            Para lo que el departamento no puede resolver solo: un conflicto entre áreas, una
            excepción a la normativa o un caso que necesita una decisión de Gobernanza.
          </p>
          <Textarea
            aria-label="Qué intervención necesita y por qué"
            rows={3}
            maxLength={2000}
            placeholder="Qué intervención necesita y por qué"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            icon="support_agent"
            disabled={notes.trim().length < 10 || create.isPending}
          >
            Enviar a Gobernanza
          </Button>
        </form>
      )}
    </section>
  );
}
