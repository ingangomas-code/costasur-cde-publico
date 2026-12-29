import { useState } from "react";
import { Button, useToast } from "../../ui";
import type { DocumentUploadButtonProps } from "./components";
import { uploadedToast } from "./logic";
import { UploadDialog, type UploadTarget } from "./UploadDialog";

/** Botón de carga (v1 o nueva versión) con validación, progreso y errores claros. */
export function DocumentUploadButton({
  projectId,
  category,
  categories,
  fixedTitle,
  documentId,
  label,
  onUploaded,
}: DocumentUploadButtonProps) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const target: UploadTarget = documentId
    ? { kind: "version", documentId, documentTitle: fixedTitle }
    : { kind: "new", categories: categories ?? [category], fixedTitle };
  const text = label ?? (documentId ? "Cargar nueva versión" : "Cargar documento");

  return (
    <>
      <Button
        variant={documentId ? "secondary" : "primary"}
        size="sm"
        icon={documentId ? "upload" : "upload_file"}
        onClick={() => setOpen(true)}
      >
        {text}
      </Button>
      <UploadDialog
        open={open}
        onClose={() => setOpen(false)}
        projectId={projectId}
        target={target}
        onUploaded={(result) => {
          toast.show(uploadedToast(result));
          onUploaded?.(result.document.id);
        }}
      />
    </>
  );
}
