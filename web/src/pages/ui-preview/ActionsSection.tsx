import { OPERATIONAL_STATUS } from "../../features/projects/labels";
import { ProjectStatusBadge } from "../../features/projects/ProjectStatusBadge";
import { Button, Card, FormatIcon, IconButton, ProgressBar, ProgressRing } from "../../ui";
import { Section, Specimen } from "./Section";

/** Botones, insignias de estado operativo y barras de progreso del trámite. */
export function ActionsSection() {
  return (
    <Section id="acciones" title="Acciones y estado">
      <Card className="space-y-6">
        <Specimen label="Variantes">
          <div className="flex flex-wrap gap-2">
            <Button icon="add">Nuevo expediente</Button>
            <Button variant="secondary" icon="upload_file">
              Subir versión
            </Button>
            <Button variant="confirm" icon="task_alt">
              Aprobar y sellar
            </Button>
            <Button variant="ghost">Cancelar</Button>
            <Button variant="danger" icon="block">
              Paralizar obra
            </Button>
          </div>
        </Specimen>
        <Specimen label="Tamaños y estados">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm">Pequeño</Button>
            <Button>Mediano</Button>
            <Button size="lg">Grande</Button>
            <Button loading>Guardando</Button>
            <Button disabled>Deshabilitado</Button>
            <IconButton icon="more_vert" label="Más acciones" />
            <IconButton icon="download" label="Descargar" />
          </div>
        </Specimen>
      </Card>

      <Card className="mt-4 space-y-6">
        <Specimen label="Estado operativo del expediente">
          <div className="flex flex-wrap gap-2">
            {Object.keys(OPERATIONAL_STATUS).map((status) => (
              <ProjectStatusBadge key={status} status={status as keyof typeof OPERATIONAL_STATUS} />
            ))}
          </div>
        </Specimen>
        <Specimen label="Formatos de archivo">
          <div className="flex flex-wrap gap-4">
            <FormatIcon format="pdf" />
            <FormatIcon format="dwg" />
            <FormatIcon format="imagen" />
            <FormatIcon format="ifc" />
          </div>
        </Specimen>
        <Specimen label="Progreso del trámite (nunca avance de obra ni financiero)">
          <div className="grid gap-5 sm:grid-cols-2">
            <ProgressBar value={38} label="Requisitos de inicio entregados" />
            <ProgressBar value={72} tone="info" label="Inspecciones completadas" />
            <ProgressBar value={15} tone="warning" label="Revisión departamental" />
            <ProgressBar value={100} label="Cierre documental" />
          </div>
          <div className="mt-4 flex items-center gap-2 text-label text-muted">
            <ProgressRing value={93} label="Planos técnicos: 13 de 14" />
            Planos técnicos · 13 de 14
          </div>
        </Specimen>
      </Card>
    </Section>
  );
}
