import type { CSSProperties } from "react";
import { cn, Icon } from "../../ui";

/**
 * Flechita redonda sobre el borde de una columna, la misma que pliega el menú principal: apunta
 * hacia donde se va la columna (abierta) o hacia donde vuelve (plegada).
 */
export function EdgeToggle({
  side,
  open,
  label,
  onClick,
  style,
}: {
  side: "left" | "right";
  open: boolean;
  label: string;
  onClick: () => void;
  style: CSSProperties;
}) {
  const pointsLeft = side === "left" ? open : !open;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-expanded={open}
      data-tip={label}
      style={style}
      className={cn(
        "absolute top-1/2 z-30 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full bg-surface text-muted shadow-e1",
        "transition-[color,box-shadow,left,right] duration-200 hover:text-ink hover:shadow-e2",
        "pointer-coarse:h-8 pointer-coarse:w-8",
      )}
    >
      <Icon name={pointsLeft ? "chevron_left" : "chevron_right"} size={18} />
    </button>
  );
}
