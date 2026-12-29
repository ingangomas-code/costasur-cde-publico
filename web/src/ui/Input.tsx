import type { InputHTMLAttributes } from "react";
import { cn } from "./cn";
import { controlClasses, useFieldProps } from "./field-context";

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  const field = useFieldProps(rest);
  return (
    <input
      {...rest}
      {...field}
      className={cn(controlClasses, "h-10 pointer-coarse:h-11", className)}
    />
  );
}
