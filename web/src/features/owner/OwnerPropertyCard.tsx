import { useState } from "react";
import { BrandBanner } from "../portal/BrandBanner";
import { PHASE_LABELS } from "../projects/labels";
import { ProjectStatusBadge } from "../projects/ProjectStatusBadge";
import type { PropertyWithProjects } from "../properties/api";
import { SolicitudesModal } from "../solicitudes/SolicitudesModal";
import { Button, Icon, StatusBadge } from "../../ui";

interface OwnerPropertyCardProps {
  property: PropertyWithProjects;
  onOpenProject: (projectId: string) => void;
  onNewProject: (propertyId: string) => void;
}

/**
 * Tarjeta de propiedad del MVP con sus expedientes: el activo es la entidad permanente y cada
 * obra es un proceso ligado a él. Solo uno puede estar abierto a la vez (0084): mientras lo
 * esté, en lugar de «Iniciar proyecto» se ofrece «Solicitudes» de ese expediente.
 */
export function OwnerPropertyCard({
  property,
  onOpenProject,
  onNewProject,
}: OwnerPropertyCardProps) {
  const isLot = property.build_status === "solar";
  const openProject = property.projects.find((project) => project.phase !== "archivo");
  const [asking, setAsking] = useState(false);
  return (
    <article className="overflow-hidden rounded-panel border border-line bg-surface">
      <BrandBanner eyebrow="Propiedad registrada desde el día uno" title={property.name} />
      <div className="p-6 md:p-7">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-caption text-muted">{property.property_code}</p>
            <p className="mt-2 flex items-center gap-2 text-sm text-muted">
              <Icon name="location_on" size={16} />
              {property.address ?? "Ubicación pendiente de registrar"}
            </p>
          </div>
          <StatusBadge
            tone="success"
            icon={isLot ? "landscape" : "villa"}
            label={isLot ? "Solar sin construir" : "Villa construida"}
            className="shrink-0"
          />
        </div>

        <div className="mt-5 border-t border-line pt-5">
          {property.projects.length ? (
            <ul className="space-y-2" aria-label={`Expedientes de ${property.name}`}>
              {property.projects.map((project) => (
                <li key={project.id}>
                  <button
                    type="button"
                    onClick={() => onOpenProject(project.id)}
                    className="group block w-full rounded-panel bg-canvas-sunken px-4 py-3 text-left transition-colors hover:bg-accent-soft"
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span className="truncate text-caption text-muted">
                        {project.project_code}
                      </span>
                      <Icon
                        name="arrow_forward"
                        className="shrink-0 text-accent-strong transition-transform group-hover:translate-x-1"
                      />
                    </span>
                    <span className="mt-1 block text-sm font-semibold text-ink">
                      {project.title}
                    </span>
                    <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
                      <ProjectStatusBadge status={project.operational_status} size="sm" />
                      <span className="text-caption text-muted">
                        Fase: {PHASE_LABELS[project.phase]}
                      </span>
                    </span>
                    <span className="sr-only">Entrar al proyecto</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-warning">Sin expediente de obra registrado todavía.</p>
          )}
          {property.status !== "archived" && openProject && (
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
              <Button variant="secondary" size="sm" icon="add" onClick={() => setAsking(true)}>
                Solicitudes
              </Button>
              <span className="text-caption text-muted">
                Cambios, ampliaciones, permisos y reuniones de {openProject.project_code}.
              </span>
              <SolicitudesModal
                projectId={openProject.id}
                projectCode={openProject.project_code}
                open={asking}
                onClose={() => setAsking(false)}
                onOpenProject={() => onOpenProject(openProject.id)}
              />
            </div>
          )}
          {property.status !== "archived" && !openProject && (
            <Button
              variant="ghost"
              size="sm"
              icon="add"
              className="mt-4"
              onClick={() => onNewProject(property.id)}
            >
              Iniciar proyecto en esta propiedad
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}
