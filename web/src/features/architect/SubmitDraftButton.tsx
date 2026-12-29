import { errorMessage } from "../../lib/api";
import { Button, useToast } from "../../ui";
import { useSubmitVersion } from "../documents";

/** Somete a revisión una versión vigente que quedó en borrador (app.submit_document_version). */
export function SubmitDraftButton({
  projectId,
  documentId,
  versionId,
}: {
  projectId: string;
  documentId: string;
  versionId: string;
}) {
  const toast = useToast();
  const submit = useSubmitVersion(documentId, projectId);
  return (
    <Button
      size="sm"
      icon="send"
      loading={submit.isPending}
      // mutateAsync: el botón desaparece en cuanto el documento deja de ser borrador; con
      // mutate() el aviso se perdería al desmontarse.
      onClick={() =>
        void submit.mutateAsync(versionId).then(
          () => toast.show({ tone: "success", title: "Documento sometido a revisión" }),
          (error: unknown) =>
            toast.show({
              tone: "error",
              title: "No fue posible someter el documento",
              description: errorMessage(error),
            }),
        )
      }
    >
      Someter a revisión
    </Button>
  );
}
