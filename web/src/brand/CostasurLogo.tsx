import { MarkPaths, type BrandAnimation, type BrandTone } from "./MarkPaths";

export type LogoVariant = "horizontal" | "vertical" | "isotipo";

interface CostasurLogoProps {
  variant?: LogoVariant;
  tone?: BrandTone;
  animate?: BrandAnimation;
  /** Alto en píxeles; el ancho se deriva de la proporción oficial. */
  height?: number;
  className?: string;
}

const FONT = "'Montserrat', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";

const TEXT: Record<BrandTone, { main: string; sub: string; subOpacity?: number; line: string }> = {
  color: { main: "#008729", sub: "#0189D3", line: "#D1D5DB" },
  white: { main: "#FFFFFF", sub: "#FFFFFF", subOpacity: 0.9, line: "rgba(255,255,255,0.4)" },
  mono: { main: "#1A1A1A", sub: "#4B5563", line: "#9CA3AF" },
};

const BOXES: Record<LogoVariant, { w: number; h: number }> = {
  horizontal: { w: 640, h: 200 },
  vertical: { w: 380, h: 330 },
  isotipo: { w: 240, h: 240 },
};

/**
 * Logotipo oficial Costasur Casa de Campo (variantes de docs/BRANDING.md), en línea para animarlo.
 * Mínimos: horizontal 110 px de ancho, isotipo 24 px.
 */
export function CostasurLogo({
  variant = "horizontal",
  tone = "color",
  animate = "none",
  height = 40,
  className,
}: CostasurLogoProps) {
  const box = BOXES[variant];
  const text = TEXT[tone];
  const width = Math.round((height * box.w) / box.h);

  return (
    <svg
      viewBox={`0 0 ${box.w} ${box.h}`}
      width={width}
      height={height}
      role="img"
      aria-label="Costasur Casa de Campo"
      className={className}
    >
      {variant === "isotipo" && <MarkPaths tone={tone} animate={animate} />}

      {variant === "horizontal" && (
        <>
          <g transform="translate(12, 10) scale(0.75)">
            <MarkPaths tone={tone} animate={animate} />
          </g>
          <line x1="210" y1="42" x2="210" y2="158" stroke={text.line} strokeWidth="2" />
          <g data-part="tipografia-costasur" fontFamily={FONT}>
            <text x="236" y="106" fontSize="56" fontWeight="800" letterSpacing="5" fill={text.main}>
              COSTASUR
            </text>
            <text
              x="239"
              y="142"
              fontSize="20"
              fontWeight="600"
              letterSpacing="6.5"
              fill={text.sub}
              fillOpacity={text.subOpacity}
            >
              CASA DE CAMPO®
            </text>
          </g>
        </>
      )}

      {variant === "vertical" && (
        <>
          <g transform="translate(94, 14) scale(0.8)">
            <MarkPaths tone={tone} animate={animate} />
          </g>
          <g data-part="tipografia-costasur" fontFamily={FONT} textAnchor="middle">
            <text x="190" y="264" fontSize="48" fontWeight="800" letterSpacing="5" fill={text.main}>
              COSTASUR
            </text>
            <text
              x="190"
              y="296"
              fontSize="17"
              fontWeight="600"
              letterSpacing="6"
              fill={text.sub}
              fillOpacity={text.subOpacity}
            >
              CASA DE CAMPO®
            </text>
          </g>
        </>
      )}
    </svg>
  );
}
