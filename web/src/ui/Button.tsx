import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";
import { Icon } from "./Icon";
import { Spinner } from "./Spinner";

/**
 * Variantes (ADR 0023): `primary` en verde Costasur es la acción principal de la pantalla;
 * `confirm` (aprobar y sellar) comparte ese verde; `secondary` con borde; `ghost` sin fondo;
 * `danger` para acciones destructivas; `dark` se mantiene por compatibilidad (igual que `primary`).
 */
export type ButtonVariant = "primary" | "confirm" | "secondary" | "ghost" | "danger" | "dark";
export type ButtonSize = "sm" | "md" | "lg";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-accent text-white hover:bg-accent-strong",
  confirm: "bg-accent text-white hover:bg-accent-strong",
  secondary: "bg-surface text-ink-soft shadow-control hover:bg-canvas-sunken",
  ghost: "text-muted hover:bg-canvas-sunken hover:text-ink",
  danger: "bg-danger text-white hover:bg-danger-strong",
  dark: "bg-accent text-white hover:bg-accent-strong",
};

// Alturas de 32, 36 y 40 px; con puntero táctil crecen para un objetivo cómodo.
const SIZES: Record<ButtonSize, string> = {
  sm: "h-8 gap-1.5 px-3.5 text-caption font-medium pointer-coarse:h-10",
  md: "h-9 gap-2 px-4 text-label pointer-coarse:h-11",
  lg: "h-10 gap-2 px-5 text-label pointer-coarse:h-11",
};

interface ButtonStyleOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
}

/** Clases de botón reutilizables (también para enlaces con aspecto de botón). */
export function buttonClasses({
  variant = "primary",
  size = "md",
  fullWidth,
  className,
}: ButtonStyleOptions = {}) {
  return cn(
    "cde-btn inline-flex select-none items-center justify-center rounded-full font-medium whitespace-nowrap",
    `cde-btn-${variant}`,
    "transition-[background-color,color,box-shadow,transform] active:scale-[0.97]",
    "disabled:pointer-events-none disabled:opacity-40",
    VARIANTS[variant],
    SIZES[size],
    fullWidth && "w-full",
    className,
  );
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, ButtonStyleOptions {
  icon?: string;
  iconRight?: string;
  loading?: boolean;
  children: ReactNode;
}

export function Button({
  variant,
  size = "md",
  fullWidth,
  icon,
  iconRight,
  loading,
  disabled,
  className,
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  const iconSize = size === "sm" ? 16 : 18;
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses({ variant, size, fullWidth, className })}
      {...rest}
    >
      {loading ? <Spinner size={iconSize} /> : icon && <Icon name={icon} size={iconSize} />}
      <span>{children}</span>
      {iconRight && !loading && <Icon name={iconRight} size={iconSize} />}
    </button>
  );
}
