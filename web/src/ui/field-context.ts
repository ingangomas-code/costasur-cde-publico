import { createContext, useContext, type AriaAttributes } from "react";

export interface FieldContextValue {
  id: string;
  describedBy?: string;
  invalid: boolean;
  required: boolean;
}

export const FieldContext = createContext<FieldContextValue | null>(null);

/** Une las props del campo (id, aria-*) con las que el control reciba explícitamente. */
export function useFieldProps(props: {
  id?: string;
  required?: boolean;
  "aria-describedby"?: string;
  "aria-invalid"?: AriaAttributes["aria-invalid"];
}) {
  const field = useContext(FieldContext);
  const describedBy =
    [field?.describedBy, props["aria-describedby"]].filter(Boolean).join(" ") || undefined;
  const invalid =
    field?.invalid || props["aria-invalid"] === true || props["aria-invalid"] === "true";
  return {
    id: props.id ?? field?.id,
    required: props.required ?? field?.required,
    "aria-describedby": describedBy,
    "aria-invalid": invalid || undefined,
  };
}

// Campos de 40 px, borde de 1 px y foco verde con anillo suave.
export const controlClasses =
  "cde-field w-full rounded-control border border-line-strong bg-surface px-4 text-label font-normal " +
  "text-ink placeholder:text-subtle transition-[border-color,box-shadow] outline-none " +
  "hover:border-subtle focus:border-accent focus:ring-3 focus:ring-accent-line " +
  "disabled:cursor-not-allowed disabled:bg-canvas-sunken disabled:text-muted " +
  "aria-invalid:border-danger aria-invalid:focus:ring-danger-soft";
