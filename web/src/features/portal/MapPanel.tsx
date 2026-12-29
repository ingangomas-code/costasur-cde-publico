import { useMemo } from "react";
import { cn, ErrorState, Icon, Skeleton } from "../../ui";
import { CasaDeCampoMap } from "../../ui/map";
import { useProperties } from "../properties/api";
import { MARKER_LEGEND, propertyMarkers } from "../properties/mapMarkers";
import { Eyebrow } from "./PageLayout";

interface MapPanelProps {
  title?: string;
  subtitle?: string;
  heightClassName?: string;
}

/**
 * Mapa GIS del MVP (CasaDeCampoMap): Casa de Campo completo con satélite o mapa, capa de
 * contexto real (golf, aeropuerto, playa, marina, Altos de Chavón) y los activos que este
 * usuario puede ver, coloreados por el estado de su expediente.
 */
export function MapPanel({
  title = "Casa de Campo y propiedades del CDE",
  subtitle = "Mapa de ubicación operativa · La Romana",
  heightClassName = "h-[320px] md:h-[440px]",
}: MapPanelProps) {
  const properties = useProperties();
  const markers = useMemo(() => propertyMarkers(properties.data ?? []), [properties.data]);

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <Eyebrow>{subtitle}</Eyebrow>
          <h2 className="mt-0.5 font-display text-title text-ink">{title}</h2>
        </div>
        {properties.data && (
          <span className="inline-flex items-center gap-1.5 text-caption text-muted">
            <Icon name="map" size={16} />
            {markers.length} {markers.length === 1 ? "propiedad" : "propiedades"} en el mapa
          </span>
        )}
      </div>
      {properties.error ? (
        <ErrorState error={properties.error} compact onRetry={() => void properties.refetch()} />
      ) : properties.isLoading ? (
        <Skeleton className={cn("rounded-panel", heightClassName)} />
      ) : (
        <>
          <CasaDeCampoMap
            title={`${title}: mapa de Casa de Campo`}
            markers={markers}
            className={heightClassName}
          />
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted">
            {MARKER_LEGEND.map((item) => (
              <li key={item.label} className="flex items-center gap-1.5">
                <span className={cn("h-2 w-2 rounded-full", item.tone)} />
                {item.label}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
