import { useId, type ReactNode } from "react";
import { cn } from "./cn";
import { FieldContext } from "./field-context";
import { Icon } from "./Icon";

interface FormFieldProps {
  label: string;
  /** Ayuda bajo el control. */
  hint?: ReactNode;
  /** Mensaje de error: marca el control como inválido y se anuncia. */
  error?: string | null;
  required?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Envuelve un Input/Select/Textarea: etiqueta asociada, ayuda y error enlazados con
 * aria-describedby, sin tener que repetir ids a mano.
 */
export function FormField({
  label,
  hint,
  error,
  required = false,
  className,
  children,
}: FormFieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;

  return (
    <FieldContext.Provider value={{ id, describedBy, invalid: Boolean(error), required }}>
      <div className={cn("flex flex-col gap-1.5", className)}>
        <label htmlFor={id} className="text-label text-ink-soft">
          {label}
          {required && (
            <span className="ml-0.5 text-danger" aria-hidden>
              *
            </span>
          )}
        </label>
        {children}
        {error && (
          <p id={errorId} className="flex items-center gap-1 text-caption text-danger">
            <Icon name="error" size={14} />
            {error}
          </p>
        )}
        {hint && (
          <p id={hintId} className="text-caption text-muted">
            {hint}
          </p>
        )}
      </div>
    </FieldContext.Provider>
  );
}
