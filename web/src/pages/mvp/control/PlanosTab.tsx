import type { DocumentCategory } from "@cde/shared";
import { useRef } from "react";
import { DocumentCenter, DocumentViewer } from "../../../features/documents";

/** Categorías del juego de planos que consulta Control de Obras (como el MVP). */
export const PLAN_CATEGORIES: DocumentCategory[] = [
  "arquitectonico",
  "estructural",
  "electrico",
  "hidrosanitario",
  "climatizacion",
  "paisajismo",
  "cad",
];

/** Pestaña «Planos y Visor»: documento elegido desde el expediente y juego de planos. */
export function PlanosTab({
  projectId,
  documentId,
}: {
  projectId: string;
  documentId: string | null;
}) {
  const viewerRef = useRef<HTMLDivElement>(null);
  // «Ver» sobre el documento que ya está abierto arriba: se lleva la vista hasta él (sin duplicar).
  const focusOpen = (id: string) => {
    if (id !== documentId) return false;
    viewerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    return true;
  };
  return (
    <div className="space-y-6">
      {documentId && (
        <div ref={viewerRef} className="scroll-mt-24">
          <DocumentViewer documentId={documentId} canAnnotate />
        </div>
      )}
      <DocumentCenter
        projectId={projectId}
        categories={PLAN_CATEGORIES}
        title="Juego de planos"
        onOpenCurrent={focusOpen}
      />
    </div>
  );
}
