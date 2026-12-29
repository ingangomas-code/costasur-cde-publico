import { useId, useState, type DragEvent } from "react";
import { cn, Icon } from "../../ui";
import { ACCEPT_ATTRIBUTE, ACCEPTED_FORMATS_TEXT, formatBytes, MAX_UPLOAD_MB } from "./logic";

interface FilePickerProps {
  file: File | null;
  error: string | null;
  disabled?: boolean;
  onChange: (file: File | null) => void;
}

/** Zona para soltar o elegir un archivo, con el formato y el tamaño admitidos a la vista. */
export function FilePicker({ file, error, disabled, onChange }: FilePickerProps) {
  const id = useId();
  const [dragging, setDragging] = useState(false);

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    onChange(event.dataTransfer.files[0] ?? null);
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={id}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={cn(
          "flex cursor-pointer flex-col items-center gap-2 rounded-panel border border-dashed px-4 py-6 text-center transition-colors",
          dragging
            ? "border-accent bg-accent-soft"
            : "border-line-strong bg-canvas-sunken hover:bg-canvas-sunken",
          error && "border-danger-line bg-danger-soft",
          disabled && "cursor-not-allowed opacity-60",
        )}
      >
        <Icon name={file ? "description" : "upload_file"} size={28} className="text-accent" />
        {file ? (
          <span className="text-sm font-medium text-ink-soft">
            {file.name} <span className="text-muted">· {formatBytes(file.size)}</span>
          </span>
        ) : (
          <span className="text-sm font-medium text-ink-soft">
            Arrastra el archivo aquí o haz clic para elegirlo
          </span>
        )}
        <span className="text-small text-muted">
          {ACCEPTED_FORMATS_TEXT} · máximo {MAX_UPLOAD_MB} MB
        </span>
      </label>
      <input
        id={id}
        type="file"
        aria-label="Archivo"
        className="sr-only"
        accept={ACCEPT_ATTRIBUTE}
        disabled={disabled}
        aria-invalid={Boolean(error) || undefined}
        onChange={(event) => onChange(event.target.files?.[0] ?? null)}
      />
      {error && (
        <p role="alert" className="flex items-center gap-1 text-small text-danger">
          <Icon name="error" size={16} />
          {error}
        </p>
      )}
    </div>
  );
}
