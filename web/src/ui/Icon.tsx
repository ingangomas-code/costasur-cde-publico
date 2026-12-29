import { cn } from "./cn";

interface IconProps {
  /** Nombre de Material Symbols Outlined (p. ej. "construction"). */
  name: string;
  filled?: boolean;
  /** Tamaño en píxeles (por defecto 20). */
  size?: number;
  className?: string;
}

/** Icono decorativo: siempre acompaña a un texto o a un aria-label en el control que lo contiene. */
export function Icon({ name, filled, size = 20, className }: IconProps) {
  return (
    <span
      aria-hidden
      className={cn(
        "material-symbols-outlined shrink-0 leading-none",
        filled && "icon-filled",
        className,
      )}
      style={{ fontSize: size, width: size, height: size }}
    >
      {name}
    </span>
  );
}
