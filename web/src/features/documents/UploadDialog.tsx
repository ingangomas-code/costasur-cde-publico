import type { DocumentCategory, DocumentUploadResponse } from "@cde/shared";
import { useRef, useState, type FormEvent } from "react";
import { Button, FormField, Input, Modal, ProgressBar, Select, Textarea } from "../../ui";
import { useAddVersion, useUploadDocument } from "./api";
import { FilePicker } from "./FilePicker";
import { CATEGORY_LABELS } from "./labels";
import { titleFromFilename, uploadErrorMessage, validateUploadFile } from "./logic";

export type UploadTarget =
  | { kind: "new"; categories: DocumentCategory[]; fixedTitle?: string }
  | { kind: "version"; documentId: string; documentTitle?: string };

interface UploadDialogProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  target: UploadTarget;
  onUploaded?: (result: DocumentUploadResponse) => void;
}

/** Diálogo de carga: v1 de un documento nuevo o nueva versión de uno existente. */
export function UploadDialog(props: UploadDialogProps) {
  // Se monta solo abierto: cada apertura empieza con el formulario limpio.
  return props.open ? <UploadDialogBody {...props} /> : null;
}

function UploadDialogBody({ onClose, projectId, target, onUploaded }: UploadDialogProps) {
  const isVersion = target.kind === "version";
  const categories = target.kind === "new" ? target.categories : [];
  const fixedTitle = target.kind === "new" ? target.fixedTitle : undefined;

  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [category, setCategory] = useState<DocumentCategory | "">(categories[0] ?? "");
  const [title, setTitle] = useState(fixedTitle ?? "");
  const [titleTouched, setTitleTouched] = useState(Boolean(fixedTitle));
  const [description, setDescription] = useState("");
  const [visibleToOwner, setVisibleToOwner] = useState(false);
  const [submit, setSubmit] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const uploadNew = useUploadDocument(projectId);
  const addVersion = useAddVersion(isVersion ? target.documentId : "", projectId);
  const busy = uploadNew.isPending || addVersion.isPending;

  function pickFile(next: File | null) {
    setError(null);
    setFile(next);
    setFileError(next ? validateUploadFile(next) : null);
    if (next && !titleTouched) setTitle(titleFromFilename(next.name));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!file) {
      setFileError("Selecciona un archivo.");
      return;
    }
    const invalid = validateUploadFile(file);
    if (invalid) {
      setFileError(invalid);
      return;
    }
    if (!isVersion && (!category || !title.trim())) {
      setError(
        !category ? "Elige la categoría del documento." : "Escribe el título del documento.",
      );
      return;
    }

    abort.current = new AbortController();
    const onProgress = ({ fraction }: { fraction: number }) => setProgress(fraction * 100);
    setProgress(0);
    try {
      const result = isVersion
        ? await addVersion.mutateAsync({ file, submit, onProgress, signal: abort.current.signal })
        : await uploadNew.mutateAsync({
            file,
            category: category as DocumentCategory,
            title: title.trim(),
            description: description.trim() || undefined,
            visibleToOwner,
            submit,
            onProgress,
            signal: abort.current.signal,
          });
      onUploaded?.(result);
      onClose();
    } catch (reason) {
      setProgress(null);
      setError(uploadErrorMessage(reason));
    }
  }

  function cancel() {
    if (busy) abort.current?.abort();
    else onClose();
  }

  const heading = isVersion ? "Cargar nueva versión" : "Cargar documento";
  const subtitle = isVersion
    ? `Pasa a ser la versión vigente de «${target.documentTitle ?? "el documento"}». Las anteriores se conservan.`
    : "Se registra como v1 en el expediente. Nada se borra: las versiones se archivan.";

  return (
    <Modal
      open
      onClose={cancel}
      title={heading}
      description={subtitle}
      footer={
        <>
          <Button variant="secondary" onClick={cancel}>
            {busy ? "Cancelar subida" : "Cancelar"}
          </Button>
          <Button
            type="submit"
            form="cde-upload-form"
            icon="upload"
            loading={busy}
            disabled={!file || Boolean(fileError)}
          >
            {isVersion ? "Subir versión" : "Subir documento"}
          </Button>
        </>
      }
    >
      <form id="cde-upload-form" onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        <FilePicker file={file} error={fileError} disabled={busy} onChange={pickFile} />

        {!isVersion && categories.length > 1 && (
          <FormField label="Categoría" required>
            <Select
              value={category}
              disabled={busy}
              onChange={(event) => setCategory(event.target.value as DocumentCategory)}
              options={categories.map((value) => ({ value, label: CATEGORY_LABELS[value] }))}
            />
          </FormField>
        )}

        {!isVersion && (
          <FormField
            label="Título"
            required
            hint={fixedTitle ? "El título lo fija el CDE para este documento." : undefined}
          >
            <Input
              value={title}
              disabled={busy || Boolean(fixedTitle)}
              maxLength={200}
              onChange={(event) => {
                setTitle(event.target.value);
                setTitleTouched(true);
              }}
            />
          </FormField>
        )}

        {!isVersion && (
          <FormField label="Descripción">
            <Textarea
              rows={2}
              value={description}
              disabled={busy}
              maxLength={2000}
              onChange={(event) => setDescription(event.target.value)}
            />
          </FormField>
        )}

        <fieldset className="flex flex-col gap-2 text-sm text-ink-soft" disabled={busy}>
          <Checkbox checked={submit} onChange={setSubmit}>
            Someter a revisión al cargar
          </Checkbox>
          {!isVersion && (
            <Checkbox checked={visibleToOwner} onChange={setVisibleToOwner}>
              Visible para el propietario
            </Checkbox>
          )}
        </fieldset>

        {progress !== null && (
          <ProgressBar value={progress} label="Subiendo archivo" tone="info" size="sm" />
        )}
        {error && (
          <p
            role="alert"
            className="rounded-xl border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger"
          >
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}

function Checkbox({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  children: string;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2">
      <input
        type="checkbox"
        className="size-4 accent-[var(--color-brand)]"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {children}
    </label>
  );
}
