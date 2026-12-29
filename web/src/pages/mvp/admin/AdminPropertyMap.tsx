import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Eyebrow } from "../../../features/portal/PageLayout";
import { ProjectStatusBadge } from "../../../features/projects/ProjectStatusBadge";
import { formatPercent } from "../../../features/projects/labels";
import { useMapProperties, type PropertyWithProjects } from "../../../features/properties/api";
import {
  ADJACENT_TO_LABELS,
  BUILD_STATUS_LABELS,
  PROPERTY_TYPE_LABELS,
} from "../../../features/properties/labels";
import { cn, EmptyState, ErrorState, IconButton, Skeleton } from "../../../ui";
import { CasaDeCampoMap } from "../../../ui/map";
import {
  MARKER_LEGEND,
  markerTone,
  propertyMarkers,
  toLatLon,
} from "../../../features/properties/mapMarkers";
import { osmLink } from "./mapMath";

/** El mapa manda en la pantalla: casi todo el alto de la ventana en computadora. */
const MAP_HEIGHT = "h-[360px] md:h-[calc(100dvh-19rem)] md:min-h-[480px]";

/**
 * Mapa principal del Administrador (CasaDeCampoMap + AdminLiveMapSummary del MVP): el
 * inventario real con sus coordenadas, marcadores y una lista sincronizada. Al lado del
 * mapa va lo que pase la pantalla en `aside` (las sesiones del Comité y el Directorio).
 */
export function AdminPropertyMap({ aside }: { aside?: ReactNode }) {
  const properties = useMapProperties();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const rows = useMemo(() => properties.data ?? [], [properties.data]);
  const markers = useMemo(() => propertyMarkers(rows), [rows]);
  const selected = rows.find((property) => property.id === selectedId) ?? null;
  const withoutCoordinates = rows.length - markers.length;
  const villas = rows.filter((property) => property.build_status === "villa").length;
  const activeWorks = rows.filter((p) => p.projects[0]?.operational_status === "obra_activa");

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div>
          <Eyebrow>Mapa principal</Eyebrow>
          <h2 className="mt-0.5 font-display text-title text-ink">
            Casa de Campo y propiedades del CDE
          </h2>
        </div>
        <span className="text-caption text-muted">
          {properties.isLoading
            ? "Ubicación operativa"
            : `${rows.length} propiedades · ${villas} villas · ${rows.length - villas} solares · ${activeWorks.length} obras activas`}
        </span>
      </div>

      {properties.error ? (
        <ErrorState error={properties.error} onRetry={() => void properties.refetch()} />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-8">
          <div className="min-w-0">
            <div className="relative">
              {properties.isLoading ? (
                <Skeleton className={cn("rounded-panel", MAP_HEIGHT)} />
              ) : markers.length ? (
                <CasaDeCampoMap
                  title="Mapa de Casa de Campo con las propiedades del CDE"
                  markers={markers}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  className={MAP_HEIGHT}
                />
              ) : (
                <EmptyState
                  icon="location_off"
                  title="Sin coordenadas registradas"
                  description="Ningún activo visible tiene latitud y longitud."
                />
              )}
              {selected && (
                <SelectedProperty property={selected} onClose={() => setSelectedId(null)} />
              )}
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted">
              {MARKER_LEGEND.map((item) => (
                <li key={item.label} className="flex items-center gap-1.5">
                  <span className={cn("h-2 w-2 rounded-full", item.tone)} />
                  {item.label}
                </li>
              ))}
              {withoutCoordinates > 0 && <li>{withoutCoordinates} sin coordenadas</li>}
            </ul>
          </div>
          <div className="min-w-0 space-y-6">
            {aside}
            <PropertyList
              rows={rows}
              loading={properties.isLoading}
              selected={selected}
              onSelect={setSelectedId}
            />
          </div>
        </div>
      )}
    </section>
  );
}

interface PropertyListProps {
  rows: PropertyWithProjects[];
  loading: boolean;
  selected: PropertyWithProjects | null;
  onSelect: (id: string | null) => void;
}

function PropertyList({ rows, loading, selected, onSelect }: PropertyListProps) {
  if (loading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 5 }, (_, index) => (
          <Skeleton key={index} className="h-16 rounded-xl" />
        ))}
      </div>
    );
  }
  if (!rows.length) return <EmptyState compact title="No hay propiedades visibles." />;

  return (
    <div>
      <h3 className="text-heading text-ink">Propiedades</h3>
      <ul className="-mx-3 mt-1 max-h-[340px] overflow-y-auto" aria-label="Propiedades">
        {rows.map((property) => {
          const project = property.projects[0];
          const active = property.id === selected?.id;
          return (
            <li key={property.id}>
              <button
                type="button"
                onClick={() => onSelect(active ? null : property.id)}
                aria-pressed={active}
                className={cn(
                  "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors",
                  active ? "bg-accent-soft" : "hover:bg-canvas-sunken",
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className={cn("h-2 w-2 shrink-0 rounded-full", markerTone(property))} />
                  <span className="min-w-0">
                    <span className="block truncate text-label text-ink" title={property.name}>
                      {property.name}
                    </span>
                    <span className="block truncate text-caption text-muted">
                      {property.property_code} · {PROPERTY_TYPE_LABELS[property.property_type]}
                    </span>
                  </span>
                </span>
                <span className="max-w-[45%] shrink-0 truncate text-right text-caption text-muted">
                  {project ? project.project_code : "Sin expediente"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SelectedProperty({
  property,
  onClose,
}: {
  property: PropertyWithProjects;
  onClose: () => void;
}) {
  const position = toLatLon(property.latitude, property.longitude);
  return (
    <article className="animate-enter rounded-panel bg-surface p-4 max-md:mt-3 max-md:border max-md:border-line md:absolute md:bottom-12 md:left-4 md:z-10 md:max-h-[calc(100%-8rem)] md:w-80 md:overflow-y-auto md:shadow-e2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-caption text-muted">
            {property.property_code} · {property.sector ?? "Sin sector"}
          </p>
          <h3 className="mt-0.5 text-heading text-ink">{property.name}</h3>
        </div>
        <IconButton
          icon="close"
          label="Cerrar ficha"
          size="sm"
          className="-mt-1 -mr-1"
          onClick={onClose}
        />
      </div>
      <p className="mt-2 text-caption text-muted">
        {position
          ? `${position.lat.toFixed(5)}, ${position.lon.toFixed(5)}`
          : "Sin coordenadas registradas"}
        {position && (
          <>
            {" · "}
            <a
              href={osmLink(position)}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-accent-strong hover:underline"
            >
              Abrir en OpenStreetMap
            </a>
          </>
        )}
      </p>
      <TerrainFacts property={property} />
      {property.projects.length ? (
        <ul className="mt-3 space-y-2">
          {property.projects.map((project) => (
            <li key={project.id}>
              <Link
                to={`/admin/proyectos/${project.id}`}
                className="flex items-center justify-between gap-3 rounded-xl bg-canvas-sunken px-3 py-2 transition-colors hover:bg-accent-soft"
              >
                <span className="min-w-0">
                  <span
                    className="block truncate text-sm font-medium text-ink"
                    title={project.title}
                  >
                    {project.title}
                  </span>
                  <span className="block text-caption text-muted">
                    {project.project_code} · {formatPercent(project.progress_percent)} físico
                  </span>
                </span>
                <ProjectStatusBadge status={project.operational_status} size="sm" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-caption text-muted">Disponible para futura actividad.</p>
      )}
    </article>
  );
}

/** Datos del terreno del activo (R1.1): tenencia, estatus, área, frente × fondo y colindancia. */
function TerrainFacts({ property }: { property: PropertyWithProjects }) {
  const area = property.area_m2 ? `${Number(property.area_m2).toLocaleString("es-DO")} m²` : null;
  const size =
    property.lot_front_m && property.lot_depth_m
      ? `${Number(property.lot_front_m)} × ${Number(property.lot_depth_m)} m`
      : null;
  const facts = [
    PROPERTY_TYPE_LABELS[property.property_type],
    BUILD_STATUS_LABELS[property.build_status],
    area,
    size,
    property.adjacent_to && property.adjacent_to !== "ninguno"
      ? ADJACENT_TO_LABELS[property.adjacent_to]
      : null,
  ].filter(Boolean);
  return (
    <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Datos del terreno">
      {facts.map((fact) => (
        <li key={fact} className="rounded-full bg-canvas-sunken px-2.5 py-1 text-caption text-ink">
          {fact}
        </li>
      ))}
    </ul>
  );
}
