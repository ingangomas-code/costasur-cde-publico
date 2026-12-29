/*
 * Lógica del visor de planos (DWG/DXF), sin WebGL: unidades, láminas, puntos de enganche y
 * medidas. Trabaja sobre el dibujo que entrega dxf-viewer (`GetDxf()`), en coordenadas del
 * dibujo. Todo se puede probar sin navegador.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Entidad tal como la deja el analizador de dxf-viewer (solo lo que usamos). */
export interface DxfEntity {
  type: string;
  layer?: string;
  inPaperSpace?: boolean;
  vertices?: Point[];
  center?: Point;
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  position?: Point;
  startPoint?: Point;
  actualMeasurement?: number;
}

export interface ParsedDrawing {
  header?: Record<string, unknown>;
  entities?: DxfEntity[];
}

// ---------------------------------------------------------------- Unidades

export type UnitKey = "m" | "cm" | "mm" | "in" | "ft";

export const UNITS: Record<UnitKey, { label: string; toMeters: number }> = {
  m: { label: "metros", toMeters: 1 },
  cm: { label: "centímetros", toMeters: 0.01 },
  mm: { label: "milímetros", toMeters: 0.001 },
  in: { label: "pulgadas", toMeters: 0.0254 },
  ft: { label: "pies", toMeters: 0.3048 },
};

/** $INSUNITS de AutoCAD → unidad. 0 = sin unidad. */
const INSUNITS: Record<number, UnitKey> = { 1: "in", 2: "ft", 4: "mm", 5: "cm", 6: "m" };

export interface UnitGuess {
  unit: UnitKey;
  /** De dónde sale: la cabecera, las cotas o la suposición por defecto. */
  source: "cabecera" | "cotas" | "supuesta";
  /** La cabecera dice otra cosa (se avisa en el visor). */
  headerUnit: UnitKey | null;
  dimensions: number;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Una cota típica de un plano de edificación mide entre 5 cm y 60 m. */
const plausible = (meters: number) => meters >= 0.05 && meters <= 60;

/**
 * Unidad del dibujo. La cabecera ($INSUNITS) puede mentir (un plano en metros que declara
 * pulgadas): si hay cotas, manda lo que miden. Orden de preferencia: la cabecera si es
 * plausible; si no, entre metros, centímetros y milímetros, la que deja la cota típica más
 * cerca de una medida de edificación.
 */
export function guessUnits(drawing: ParsedDrawing): UnitGuess {
  const code = Number(drawing.header?.["$INSUNITS"] ?? 0);
  const headerUnit = INSUNITS[code] ?? null;
  const measures = (drawing.entities ?? [])
    .filter((e) => e.type === "DIMENSION" && typeof e.actualMeasurement === "number")
    .map((e) => e.actualMeasurement as number)
    .filter((v) => v > 0);
  if (measures.length >= 3) {
    const typical = median(measures);
    if (headerUnit && plausible(typical * UNITS[headerUnit].toMeters)) {
      return { unit: headerUnit, source: "cabecera", headerUnit, dimensions: measures.length };
    }
    // La unidad que deja la cota típica más cerca de una medida de edificación (~2,5 m).
    const candidates = (["m", "cm", "mm"] as const).filter((u) =>
      plausible(typical * UNITS[u].toMeters),
    );
    const found = candidates.sort(
      (a, b) =>
        Math.abs(Math.log10((typical * UNITS[a].toMeters) / 2.5)) -
        Math.abs(Math.log10((typical * UNITS[b].toMeters) / 2.5)),
    )[0];
    if (found) return { unit: found, source: "cotas", headerUnit, dimensions: measures.length };
  }
  if (headerUnit)
    return { unit: headerUnit, source: "cabecera", headerUnit, dimensions: measures.length };
  return { unit: "m", source: "supuesta", headerUnit: null, dimensions: measures.length };
}

// ---------------------------------------------------------------- Geometría por entidad

function arcEnds(e: DxfEntity): Point[] {
  if (!e.center || e.radius === undefined) return [];
  const angles = e.type === "ARC" ? [e.startAngle ?? 0, e.endAngle ?? 0] : [];
  return angles.map((a) => ({
    x: e.center!.x + e.radius! * Math.cos(a),
    y: e.center!.y + e.radius! * Math.sin(a),
  }));
}

/** Puntos donde engancha la medición: vértices, extremos de arcos y centros. */
export function snapPointsOf(e: DxfEntity): Point[] {
  const points: Point[] = [];
  if (e.vertices) points.push(...e.vertices);
  if (e.type === "ARC" || e.type === "CIRCLE") {
    if (e.center) points.push(e.center);
    points.push(...arcEnds(e));
  }
  return points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
}

/** Caja aproximada de una entidad (suficiente para separar láminas). */
export function boxOf(e: DxfEntity): Box | null {
  const points = [...snapPointsOf(e)];
  if (e.center && e.radius) {
    points.push(
      { x: e.center.x - e.radius, y: e.center.y - e.radius },
      { x: e.center.x + e.radius, y: e.center.y + e.radius },
    );
  }
  for (const p of [e.position, e.startPoint]) if (p) points.push(p);
  if (!points.length) return null;
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of points) {
    box.minX = Math.min(box.minX, p.x);
    box.minY = Math.min(box.minY, p.y);
    box.maxX = Math.max(box.maxX, p.x);
    box.maxY = Math.max(box.maxY, p.y);
  }
  return Number.isFinite(box.minX) ? box : null;
}

const modelSpace = (drawing: ParsedDrawing) =>
  (drawing.entities ?? []).filter((e) => !e.inPaperSpace);

// ---------------------------------------------------------------- Láminas

export interface Sheet {
  box: Box;
  entities: number;
}

/**
 * Grupos de dibujo separados en el espacio modelo (varias láminas en un mismo DWG). Se
 * rasterizan los centros de las entidades en una rejilla, se unen celdas vecinas y cada grupo
 * con suficientes entidades es una lámina; la de más dibujo va primero.
 */
export function findSheets(drawing: ParsedDrawing, cells = 80): Sheet[] {
  const boxes = modelSpace(drawing)
    .map(boxOf)
    .filter((b): b is Box => b !== null);
  if (!boxes.length) return [];
  const all = boxes.reduce(
    (acc, b) => ({
      minX: Math.min(acc.minX, b.minX),
      minY: Math.min(acc.minY, b.minY),
      maxX: Math.max(acc.maxX, b.maxX),
      maxY: Math.max(acc.maxY, b.maxY),
    }),
    { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
  );
  const size = Math.max(all.maxX - all.minX, all.maxY - all.minY) / cells || 1;
  const cellOf = (b: Box) =>
    `${Math.floor(((b.minX + b.maxX) / 2 - all.minX) / size)},${Math.floor(((b.minY + b.maxY) / 2 - all.minY) / size)}`;
  const byCell = new Map<string, Box[]>();
  for (const b of boxes) {
    const key = cellOf(b);
    byCell.set(key, [...(byCell.get(key) ?? []), b]);
  }
  const seen = new Set<string>();
  const sheets: Sheet[] = [];
  for (const start of byCell.keys()) {
    if (seen.has(start)) continue;
    const stack = [start];
    seen.add(start);
    const members: Box[] = [];
    while (stack.length) {
      const key = stack.pop()!;
      members.push(...byCell.get(key)!);
      const [cx, cy] = key.split(",").map(Number) as [number, number];
      for (let dx = -2; dx <= 2; dx++) {
        for (let dy = -2; dy <= 2; dy++) {
          const next = `${cx + dx},${cy + dy}`;
          if (!seen.has(next) && byCell.has(next)) {
            seen.add(next);
            stack.push(next);
          }
        }
      }
    }
    sheets.push({
      entities: members.length,
      box: members.reduce(
        (acc, b) => ({
          minX: Math.min(acc.minX, b.minX),
          minY: Math.min(acc.minY, b.minY),
          maxX: Math.max(acc.maxX, b.maxX),
          maxY: Math.max(acc.maxY, b.maxY),
        }),
        { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
      ),
    });
  }
  const minimum = Math.max(5, boxes.length * 0.01);
  // La lámina con más dibujo primero: es la que se abre al cargar.
  return sheets.filter((s) => s.entities >= minimum).sort((a, b) => b.entities - a.entities);
}

// ---------------------------------------------------------------- Enganche

/** Índice de puntos de enganche por rejilla: busca el más cercano en un radio. */
export class SnapIndex {
  private readonly cells = new Map<string, Point[]>();
  constructor(
    points: Point[],
    private readonly cell: number,
  ) {
    for (const p of points) {
      const key = this.key(p.x, p.y);
      const list = this.cells.get(key);
      if (list) list.push(p);
      else this.cells.set(key, [p]);
    }
  }

  private key(x: number, y: number) {
    return `${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`;
  }

  /** El punto más cercano a `p` dentro de `radius` (mismas unidades), o null. */
  nearest(p: Point, radius: number): Point | null {
    const reach = Math.ceil(radius / this.cell);
    const cx = Math.floor(p.x / this.cell);
    const cy = Math.floor(p.y / this.cell);
    let best: Point | null = null;
    let bestD = radius * radius;
    for (let dx = -reach; dx <= reach; dx++) {
      for (let dy = -reach; dy <= reach; dy++) {
        for (const q of this.cells.get(`${cx + dx},${cy + dy}`) ?? []) {
          const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
          if (d <= bestD) {
            bestD = d;
            best = q;
          }
        }
      }
    }
    return best;
  }
}

export function buildSnapIndex(drawing: ParsedDrawing, sheetSize: number): SnapIndex {
  const points = modelSpace(drawing).flatMap(snapPointsOf);
  return new SnapIndex(points, Math.max(sheetSize / 200, 1e-6));
}

// ---------------------------------------------------------------- Medidas

export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

export function pathLength(points: Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += distance(points[i - 1]!, points[i]!);
  return total;
}

/** Área de un polígono (fórmula del área de Gauss), sin signo. */
export function polygonArea(points: Point[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

const NUMBER = new Intl.NumberFormat("es-DO", {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});

/** «2,20 m» o «45,60 m²» a partir de unidades del dibujo. */
export function formatLength(drawingUnits: number, unit: UnitKey): string {
  return `${NUMBER.format(drawingUnits * UNITS[unit].toMeters)} m`;
}

export function formatArea(drawingUnits2: number, unit: UnitKey): string {
  return `${NUMBER.format(drawingUnits2 * UNITS[unit].toMeters ** 2)} m²`;
}
