import { DOMO_AVE, OLA_INFERIOR, OLA_SUPERIOR } from "./paths";

export type BrandTone = "color" | "white" | "mono";
/** none: estático · draw: trazo del domo una vez · waves: olas lentas · splash: trazo en bucle + olas. */
export type BrandAnimation = "none" | "draw" | "waves" | "splash";

const TONES: Record<BrandTone, { domo: string; ola: string }> = {
  color: { domo: "#008729", ola: "#0189D3" },
  white: { domo: "#FFFFFF", ola: "#FFFFFF" },
  mono: { domo: "#1A1A1A", ola: "#1A1A1A" },
};

interface MarkPathsProps {
  tone: BrandTone;
  animate: BrandAnimation;
}

/**
 * Los tres trazados del isotipo. Los ids oficiales (#domo-ave, #ola-superior, #ola-inferior) se
 * exponen como data-part para no repetir ids cuando hay varias marcas en la misma página.
 */
export function MarkPaths({ tone, animate }: MarkPathsProps) {
  const colors = TONES[tone];
  const draws = animate === "draw" || animate === "splash";
  const waves = animate === "waves" || animate === "splash";
  const slow = animate === "waves" ? " costasur-ola-lenta" : "";

  return (
    <g data-part="isotipo-costasur">
      <path
        data-part="domo-ave"
        d={DOMO_AVE}
        fill={colors.domo}
        fillRule="evenodd"
        pathLength={100}
        style={draws ? { color: colors.domo } : undefined}
        className={
          draws ? `costasur-trazo${animate === "splash" ? " costasur-trazo-loop" : ""}` : undefined
        }
      />
      <path
        data-part="ola-superior"
        d={OLA_SUPERIOR}
        fill={colors.ola}
        className={waves ? `costasur-ola${slow}` : undefined}
      />
      <path
        data-part="ola-inferior"
        d={OLA_INFERIOR}
        fill={colors.ola}
        className={waves ? `costasur-ola costasur-ola-retardo${slow}` : undefined}
      />
    </g>
  );
}
