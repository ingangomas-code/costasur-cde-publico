/*
 * Registro de ECharts por piezas (tree-shaking): solo entran en el bundle los tipos de gráfico
 * y componentes listados aquí. Para usar uno nuevo (p. ej. radar o heatmap), regístralo aquí
 * y añade su tipo a ChartOption.
 *
 * Este módulo solo se importa desde EChartCanvas, que se carga bajo demanda: ECharts nunca
 * forma parte del JS inicial de la aplicación.
 */
import {
  BarChart,
  GaugeChart,
  LineChart,
  PieChart,
  ScatterChart,
  type BarSeriesOption,
  type GaugeSeriesOption,
  type LineSeriesOption,
  type PieSeriesOption,
  type ScatterSeriesOption,
} from "echarts/charts";
import {
  AriaComponent,
  DatasetComponent,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TitleComponent,
  TooltipComponent,
  type DatasetComponentOption,
  type GridComponentOption,
  type LegendComponentOption,
  type MarkLineComponentOption,
  type TitleComponentOption,
  type TooltipComponentOption,
} from "echarts/components";
import * as echarts from "echarts/core";
import { SVGRenderer } from "echarts/renderers";
import { buildCostasurTheme, COSTASUR_THEME } from "./theme";

echarts.use([
  BarChart,
  LineChart,
  PieChart,
  GaugeChart,
  ScatterChart,
  AriaComponent,
  DatasetComponent,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TitleComponent,
  TooltipComponent,
  // SVG: trazos nítidos a cualquier zoom, texto seleccionable y menos memoria que canvas
  // para los volúmenes de un dashboard.
  SVGRenderer,
]);

echarts.registerTheme(COSTASUR_THEME, buildCostasurTheme());

export type ChartOption = echarts.ComposeOption<
  | BarSeriesOption
  | LineSeriesOption
  | PieSeriesOption
  | GaugeSeriesOption
  | ScatterSeriesOption
  | DatasetComponentOption
  | GridComponentOption
  | LegendComponentOption
  | MarkLineComponentOption
  | TitleComponentOption
  | TooltipComponentOption
>;

export { echarts };
