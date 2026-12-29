import { Icon, StatusBadge } from "../../ui";
import type { PropertyWithProjects } from "../properties/api";
import { BrandBanner } from "./BrandBanner";

/** Tarjeta de propiedad del portal del propietario (PropertyCard de OwnerDashboard del MVP). */
export function OwnerPropertyCard({
  property,
  onOpenProject,
}: {
  property: PropertyWithProjects;
  onOpenProject: (projectId: string) => void;
}) {
  const project = property.projects[0];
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
            icon={property.build_status === "solar" ? "landscape" : "villa"}
            label={property.build_status === "solar" ? "Solar sin construir" : "Villa construida"}
            className="shrink-0"
          />
        </div>
        <div className="mt-5 flex items-center justify-between gap-4 border-t border-line pt-5">
          {project ? (
            <button
              type="button"
              onClick={() => onOpenProject(project.id)}
              className="group flex w-full items-center justify-between gap-4 text-left text-sm font-semibold text-accent-strong transition-colors hover:text-accent"
            >
              <span>Entrar al proyecto</span>
              <Icon
                name="arrow_forward"
                size={24}
                className="transition-transform group-hover:translate-x-1"
              />
            </button>
          ) : (
            <span className="text-sm text-warning">Sin expediente de obra registrado todavía.</span>
          )}
        </div>
      </div>
    </article>
  );
}
