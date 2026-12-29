import { useParams } from "react-router-dom";
import { DocumentViewer } from "../../features/documents";
import { BackLink, PageContainer } from "../../features/portal/PageLayout";
import { Card, EmptyState } from "../../ui";

/**
 * DocumentViewerPage del MVP (/propietario/mis-propiedades/:id/documentos/:documentId):
 * enlace de vuelta al expediente y visor del documento. El propietario consulta la versión
 * vigente, el historial y las anotaciones publicadas; no anota (la BD tampoco lo permite).
 */
export default function DocumentViewerPage() {
  const { id, documentId } = useParams();
  return (
    <PageContainer>
      <div className="space-y-6">
        {/* El título visible es el del documento (h2 del visor); h1 para lectores de pantalla. */}
        <h1 className="sr-only">Visor de documento del expediente</h1>
        <BackLink to={id ? `/propietario/mis-propiedades/${id}` : "/propietario/mis-propiedades"}>
          Volver al expediente
        </BackLink>
        <Card>
          {documentId ? (
            <DocumentViewer documentId={documentId} />
          ) : (
            <EmptyState compact icon="error" title="No se indicó un documento válido." />
          )}
        </Card>
      </div>
    </PageContainer>
  );
}
