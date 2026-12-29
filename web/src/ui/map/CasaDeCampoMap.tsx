import { lazy, Suspense } from "react";
import { cn } from "../cn";
import { Skeleton } from "../Skeleton";
import type { CasaDeCampoMapProps } from "./types";

// MapLibre GL se descarga solo cuando una pantalla muestra el mapa.
const MapCanvas = lazy(() => import("./MapCanvas"));

/**
 * Mapa de Casa de Campo (La Romana) con satélite o mapa vectorial, capa de contexto real de
 * OpenStreetMap (golf, aeropuerto, playa, marina, Altos de Chavón) y las propiedades del CDE
 * como marcadores con el color de estado de su expediente.
 */
export function CasaDeCampoMap(props: CasaDeCampoMapProps) {
  return (
    <Suspense fallback={<Skeleton className={cn("rounded-panel", props.className)} />}>
      <MapCanvas {...props} />
    </Suspense>
  );
}
