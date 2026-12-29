import { useState } from "react";
import { ApiError } from "../../lib/api";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Modal,
  Skeleton,
  SkeletonText,
  useToast,
} from "../../ui";
import { Section, Specimen } from "./Section";

/** Modal, avisos y estados de carga / vacío / error. */
export function FeedbackSection() {
  const toast = useToast();
  const [open, setOpen] = useState(false);

  return (
    <Section id="feedback" title="Diálogos, avisos y estados">
      <Card className="space-y-6">
        <Specimen label="Modal y avisos">
          <div className="flex flex-wrap gap-2">
            <Button variant="dark" icon="open_in_new" onClick={() => setOpen(true)}>
              Abrir modal
            </Button>
            <Button
              variant="secondary"
              icon="check_circle"
              onClick={() =>
                toast.show({
                  tone: "success",
                  title: "Versión enviada a revisión",
                  description: "Planta de conjunto · v3",
                })
              }
            >
              Aviso de éxito
            </Button>
            <Button
              variant="secondary"
              icon="error"
              onClick={() =>
                toast.show({
                  tone: "error",
                  title: "No se pudo autorizar",
                  description: "La fase actual no permite este paso.",
                })
              }
            >
              Aviso de error
            </Button>
          </div>
        </Specimen>
        <Specimen label="Cargando">
          <div className="grid gap-4 sm:grid-cols-[120px_1fr]">
            <Skeleton className="h-24 rounded-panel" />
            <SkeletonText lines={4} />
          </div>
        </Specimen>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card padding="none">
          <EmptyState
            title="Sin expedientes"
            description="Cuando abras un expediente sobre tu activo aparecerá aquí."
          />
        </Card>
        <Card padding="none">
          <ErrorState
            error={new ApiError(500, "El servidor no respondió.")}
            onRetry={() => undefined}
          />
        </Card>
        <Card padding="none">
          <ErrorState error={new ApiError(404, "Not Found")} />
        </Card>
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Autorizar contratista"
        description="El expediente pasará a inicio de obra cuando Control de Obras lo valide."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button icon="task_alt" onClick={() => setOpen(false)}>
              Autorizar
            </Button>
          </>
        }
      >
        <p className="text-body text-ink-soft">
          Escape, el botón de cerrar o un clic fuera cierran el diálogo; el foco vuelve al botón que
          lo abrió y el resto de la página queda inerte.
        </p>
      </Modal>
    </Section>
  );
}
