import type { SelectHTMLAttributes } from "react";
import { cn } from "./cn";
import { controlClasses, useFieldProps } from "./field-context";
import { Icon } from "./Icon";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  options: SelectOption[];
  /** Opción vacía inicial (p. ej. «Selecciona…» o «Todas»). */
  placeholder?: string;
}

/** Select nativo (accesible en móvil y teclado) con flecha propia. */
export function Select({ options, placeholder, className, ...rest }: SelectProps) {
  const field = useFieldProps(rest);
  return (
    <div className="relative">
      <select
        {...rest}
        {...field}
        className={cn(
          controlClasses,
          "h-10 cursor-pointer appearance-none truncate pr-10 pointer-coarse:h-11",
          className,
        )}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      <Icon
        name="expand_more"
        size={18}
        className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-subtle"
      />
    </div>
  );
}
