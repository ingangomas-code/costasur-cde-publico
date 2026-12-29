import { MarkPaths, type BrandAnimation, type BrandTone } from "./MarkPaths";

interface CostasurMarkProps {
  /** Lado en píxeles (mínimo de marca: 24 px). */
  size?: number;
  tone?: BrandTone;
  animate?: BrandAnimation;
  /** Si se indica, el isotipo es una imagen con nombre; si no, es decorativo. */
  title?: string;
  className?: string;
}

/** Isotipo Costasur en línea (SVG), animable: #domo-ave, #ola-superior, #ola-inferior. */
export function CostasurMark({
  size = 48,
  tone = "color",
  animate = "none",
  title,
  className,
}: CostasurMarkProps) {
  return (
    <svg
      viewBox="14 16 212 206"
      width={Math.max(size, 24)}
      height={Math.max(size, 24)}
      className={className}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      overflow="visible"
    >
      <MarkPaths tone={tone} animate={animate} />
    </svg>
  );
}
