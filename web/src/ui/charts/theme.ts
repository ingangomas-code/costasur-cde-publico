/*
 * Tema ECharts "costasur" construido desde los tokens de web/src/index.css.
 * Si cambia un color de marca en el CSS, los gráficos lo heredan sin tocar este archivo.
 */

export const COSTASUR_THEME = "costasur";

/**
 * Tokens que usan los gráficos, con su valor por defecto. Desde el ADR 0020 los gráficos usan
 * el verde y el azul suavizados de la interfaz (`accent`), no los oficiales del logo.
 */
const TOKENS = {
  brand: "#007a2b",
  brandBlue: "#0a78bb",
  ink: "#0c211a",
  inkSoft: "#21352d",
  muted: "#4d6159",
  line: "#e4ece8",
  surface: "#ffffff",
  warningStrong: "#d97706",
  danger: "#d9594b",
  neutral: "#52525b",
} as const;

type TokenName = keyof typeof TOKENS;

const CSS_VAR: Record<TokenName, string> = {
  brand: "--color-accent",
  brandBlue: "--color-accent-blue",
  ink: "--color-ink",
  inkSoft: "--color-ink-soft",
  muted: "--color-muted",
  line: "--color-line",
  surface: "--color-surface",
  warningStrong: "--color-warning-strong",
  danger: "--color-danger-mid",
  neutral: "--color-neutral",
};

/** Lee los tokens del CSS en tiempo de ejecución (con valores de respaldo fuera del navegador). */
export function readTokens(
  root: Element | null = typeof document === "undefined" ? null : document.documentElement,
): Record<TokenName, string> {
  const style = root ? getComputedStyle(root) : null;
  const entries = (Object.keys(TOKENS) as TokenName[]).map((name) => {
    const value = style?.getPropertyValue(CSS_VAR[name]).trim();
    return [name, value || TOKENS[name]] as const;
  });
  return Object.fromEntries(entries) as Record<TokenName, string>;
}

/**
 * Paleta categórica: marca primero (verde, azul), luego grafito, ámbar y tonos derivados.
 * Los colores de ESTADO (obra activa, crítica…) no salen de aquí: usa statusColor().
 */
export function chartPalette(tokens = readTokens()): string[] {
  return [
    tokens.brand,
    tokens.brandBlue,
    tokens.ink,
    tokens.warningStrong,
    "#7cc29b", // verde claro
    "#8fb9df", // azul claro
    tokens.neutral,
    "#a1a1aa",
  ];
}

/** Colores semánticos de estado (PRD §12): iguales a los de StatusBadge. */
export function statusColor(
  tone: "obra_activa" | "revision" | "critica" | "finalizada" | "neutral",
  tokens = readTokens(),
): string {
  switch (tone) {
    case "obra_activa":
      return tokens.brandBlue;
    case "revision":
      return tokens.warningStrong;
    case "critica":
      return tokens.danger;
    case "finalizada":
      return tokens.brand;
    default:
      return tokens.neutral;
  }
}

export function buildCostasurTheme(tokens = readTokens()) {
  const axis = {
    axisLine: { show: true, lineStyle: { color: tokens.line } },
    axisTick: { show: false },
    axisLabel: { color: tokens.muted, fontSize: 12 },
    splitLine: { show: true, lineStyle: { color: tokens.line, type: "solid" } },
    nameTextStyle: { color: tokens.muted },
  };
  return {
    color: chartPalette(tokens),
    backgroundColor: "transparent",
    textStyle: { fontFamily: "Geist, system-ui, sans-serif", color: tokens.inkSoft },
    title: {
      textStyle: { color: tokens.ink, fontSize: 15, fontWeight: 600 },
      subtextStyle: { color: tokens.muted, fontSize: 12 },
    },
    legend: { textStyle: { color: tokens.muted }, icon: "roundRect", itemWidth: 12, itemHeight: 8 },
    tooltip: {
      backgroundColor: tokens.surface,
      borderColor: tokens.line,
      borderWidth: 1,
      padding: [8, 12],
      textStyle: { color: tokens.inkSoft, fontSize: 13 },
      extraCssText:
        "border-radius:10px;box-shadow:0 0 0 1px rgba(6,48,34,.05),0 4px 16px rgba(6,48,34,.08);",
    },
    categoryAxis: { ...axis, splitLine: { show: false } },
    valueAxis: { ...axis, axisLine: { show: false } },
    timeAxis: axis,
    bar: { itemStyle: { borderRadius: [4, 4, 0, 0] }, barMaxWidth: 32 },
    line: { symbol: "circle", symbolSize: 6, smooth: true, lineStyle: { width: 2 } },
    pie: { itemStyle: { borderColor: tokens.surface, borderWidth: 2 } },
    gauge: {
      axisLine: { lineStyle: { color: [[1, tokens.line]], width: 14 } },
      progress: { itemStyle: { color: tokens.brand } },
      pointer: { show: false },
      title: { color: tokens.muted },
      detail: { color: tokens.ink },
    },
  };
}
