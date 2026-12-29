import type { TextareaHTMLAttributes } from "react";
import { cn } from "./cn";
import { controlClasses, useFieldProps } from "./field-context";

export function Textarea({
  className,
  rows = 4,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const field = useFieldProps(rest);
  return (
    <textarea
      rows={rows}
      {...rest}
      {...field}
      className={cn(controlClasses, "resize-y py-2.5 leading-relaxed", className)}
    />
  );
}
