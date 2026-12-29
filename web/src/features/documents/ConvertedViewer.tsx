import type { RenditionView } from "@cde/shared";
import { lazy } from "react";
import { buttonClasses, EmptyState, Icon } from "../../ui";
import { renditionUrl, useRenditions, versionDownloadUrl } from "./api";
import { ViewerLoading } from "./ViewerLoading";

const DxfViewer = lazy(() => import("./cad/DxfViewer"));
const IfcViewer = lazy(() => import("./bim/IfcViewer"));

const FORMAT = {
  dwg: {
    name: "DWG",
    wait: "Convirtiendo el DWG para verlo en el navegador…",
    icon: "architecture",
  },
  ifc: {
    name: "IFC",
    wait: "Preparando el modelo IFC (un modelo grande tarda unos minutos)…",
    icon: "view_in_ar",
  },
} as const;

/**
 * Formatos que el servidor convierte antes de verse (ADR 0014): DWG → DXF y IFC → GLB con sus
 * datos. Muestra el progreso y, si la conversión no es posible, ofrece el original.
 */
export function ConvertedViewer({
  versionId,
  format,
}: {
  versionId: string;
  format: "dwg" | "ifc";
}) {
  const query = useRenditions(versionId);
  const meta = FORMAT[format];
  const renditions = query.data?.renditions ?? [];
  const status = overall(renditions);

  if (query.isPending || status === "pendiente") return <ViewerLoading label={meta.wait} />;
  if (status === "listo") {
    return format === "dwg" ? (
      <DxfViewer url={renditionUrl(versionId, "dxf")} />
    ) : (
      <IfcViewer
        modelUrl={renditionUrl(versionId, "glb")}
        dataUrl={renditionUrl(versionId, "bim")}
      />
    );
  }
  const reason =
    status === "no_disponible"
      ? `Este servidor todavía no puede convertir archivos ${meta.name}.`
      : `No fue posible convertir este ${meta.name} para el visor.`;
  return (
    <EmptyState
      icon={meta.icon}
      title={`Archivo ${meta.name}`}
      description={`${reason} Descárgalo para abrirlo en tu programa${format === "dwg" ? " CAD" : " BIM"}; el original está completo.`}
      action={
        <a href={versionDownloadUrl(versionId)} download className={buttonClasses({})}>
          <Icon name="download" size={18} />
          <span>Descargar el original</span>
        </a>
      }
    />
  );
}

/** El peor estado manda: si un derivado falta o falla, no se puede ver. */
function overall(list: RenditionView[]): RenditionView["status"] | "sin_datos" {
  if (!list.length) return "sin_datos";
  for (const status of ["fallido", "no_disponible", "pendiente"] as const) {
    if (list.some((r) => r.status === status)) return status;
  }
  return "listo";
}
