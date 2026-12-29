import type { ButtonHTMLAttributes, Ref } from "react";
import { cn } from "./cn";
import { Icon } from "./Icon";

type Tone = "default" | "onDark";

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  icon: string;
  /** Nombre accesible obligatorio (también aparece al pasar el puntero, con TooltipLayer). */
  label: string;
  tone?: Tone;
  size?: "sm" | "md";
  filled?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

const TONES: Record<Tone, string> = {
  default: "text-muted hover:bg-canvas-sunken hover:text-ink",
  onDark: "text-white/80 hover:bg-white/10 hover:text-white",
};

export function IconButton({
  icon,
  label,
  tone = "default",
  size = "md",
  filled,
  className,
  type = "button",
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      data-tip={label}
      className={cn(
        "relative inline-grid shrink-0 place-items-center rounded-full transition-colors",
        "disabled:pointer-events-none disabled:opacity-40",
        size === "sm"
          ? "h-8 w-8 pointer-coarse:h-9 pointer-coarse:w-9"
          : "h-9 w-9 pointer-coarse:h-10 pointer-coarse:w-10",
        TONES[tone],
        className,
      )}
      {...rest}
    >
      <Icon name={icon} size={size === "sm" ? 18 : 20} filled={filled} />
    </button>
  );
}
