import type { DxfViewer as DxfViewerInstance, LayerInfo } from "dxf-viewer";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn, Icon, IconButton, Select, Spinner } from "../../../ui";
import { Chip, Panel, ToolButton } from "../ViewerParts";
import {
  buildSnapIndex,
  distance,
  findSheets,
  formatArea,
  formatLength,
  guessUnits,
  pathLength,
  polygonArea,
  UNITS,
  type ParsedDrawing,
  type Point,
  type Sheet,
  type SnapIndex,
  type UnitGuess,
  type UnitKey,
} from "./cadLogic";

interface DxfViewerProps {
  url: string;
}

type Phase = "font" | "fetch" | "parse" | "prepare";
const PHASE_LABEL: Record<Phase, string> = {
  font: "Preparando tipografías…",
  fetch: "Descargando el plano…",
  parse: "Interpretando el dibujo…",
  prepare: "Preparando la escena…",
};

type Tool = "none" | "distance" | "area";
type Theme = "claro" | "oscuro";

interface Measurement {
  id: number;
  kind: "distance" | "area";
  points: Point[];
  value: number;
}

const THEME_COLOR: Record<Theme, number> = { claro: 0xf8fafc, oscuro: 0x0f172a };
/** Tipografía para los textos del plano: la sirve el propio CDE (vite.config.ts). */
const FONTS = ["/pdfjs/standard_fonts/LiberationSans-Regular.ttf"];
/** Radio de enganche en píxeles de pantalla. */
const SNAP_PX = 12;

/**
 * Visor de planos DWG/DXF (dxf-viewer + three.js, WebGL), con la barra y el panel lateral del
 * visor PDF del CDE: láminas, unidades comprobadas con las cotas, capas y medición de
 * distancias y áreas con enganche a vértices. Mide en metros del dibujo (no en píxeles).
 */
export default function DxfViewer({ url }: DxfViewerProps) {
  const container = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<DxfViewerInstance | null>(null);
  const originRef = useRef<Point>({ x: 0, y: 0 });
  const snapRef = useRef<SnapIndex | null>(null);
  const downRef = useRef<{ x: number; y: number } | null>(null);

  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [phase, setPhase] = useState<Phase>("fetch");
  const [error, setError] = useState<string | null>(null);
  const [layers, setLayers] = useState<LayerInfo[]>([]);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [sheet, setSheet] = useState<number | "todo">(0);
  const [guess, setGuess] = useState<UnitGuess | null>(null);
  const [unit, setUnit] = useState<UnitKey>("m");
  const [theme, setTheme] = useState<Theme>("claro");
  const [tool, setTool] = useState<Tool>("none");
  const [draft, setDraft] = useState<Point[]>([]);
  const [hover, setHover] = useState<{ point: Point; snapped: boolean } | null>(null);
  const [measurements, setMeasurements] = useState<Measurement[]>([]);
  const [, setFrame] = useState(0);
  // El visor y su origen en el estado: el dibujo de las medidas los usa al renderizar.
  const [viewer, setViewer] = useState<DxfViewerInstance | null>(null);
  const [origin, setOrigin] = useState<Point>({ x: 0, y: 0 });

  // Los manejadores del visor (registrados una vez) leen la herramienta y el borrador actuales.
  const toolRef = useRef(tool);
  const draftRef = useRef(draft);
  useEffect(() => {
    toolRef.current = tool;
    draftRef.current = draft;
  }, [tool, draft]);

  /** Coordenadas de pantalla (dentro del lienzo) de un punto del dibujo. */
  const toCanvas = useCallback(
    (p: Point) => {
      if (!viewer) return { x: 0, y: 0 };
      return viewer.SceneToCanvasCoord(p.x - origin.x, p.y - origin.y);
    },
    [viewer, origin],
  );

  /** Unidades del dibujo que ocupan `px` píxeles con el zoom actual. */
  const pixelsToDrawing = useCallback((px: number) => {
    const viewer = viewerRef.current;
    if (!viewer) return 0;
    const a = viewer.CanvasToSceneCoord(0, 0);
    const b = viewer.CanvasToSceneCoord(px, 0);
    return Math.abs(b.x - a.x);
  }, []);

  const fit = useCallback(
    (target: number | "todo", list: Sheet[] = sheets) => {
      const viewer = viewerRef.current;
      if (!viewer) return;
      const o = originRef.current;
      const box = target === "todo" ? null : list[target]?.box;
      if (box) viewer.FitView(box.minX - o.x, box.maxX - o.x, box.minY - o.y, box.maxY - o.y, 0.06);
      else {
        const bounds = viewer.GetBounds();
        if (bounds) viewer.FitView(bounds.minX, bounds.maxX, bounds.minY, bounds.maxY, 0.04);
      }
    },
    [sheets],
  );

  // Carga del plano: una vez por URL.
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let disposed = false;

    import("dxf-viewer")
      .then(async ({ DxfViewer: Viewer }) => {
        if (disposed) return;
        const viewer = new Viewer(element, {
          autoResize: true,
          colorCorrection: true,
          retainParsedDxf: true,
          pointerMoveEvent: true,
        });
        viewerRef.current = viewer;
        viewer.SetClearColor(THEME_COLOR.claro);
        await viewer.Load({
          url,
          fonts: FONTS,
          progressCbk: (next) => {
            if (!disposed) setPhase(next);
          },
        });
        if (disposed) return;
        const drawing = viewer.GetDxf() as ParsedDrawing;
        const loadedOrigin = viewer.GetOrigin();
        originRef.current = { x: loadedOrigin.x, y: loadedOrigin.y };
        setOrigin(originRef.current);
        setViewer(viewer);
        const found = findSheets(drawing);
        const units = guessUnits(drawing);
        const main = found[0]?.box;
        const size = main ? Math.max(main.maxX - main.minX, main.maxY - main.minY) : 1;
        snapRef.current = buildSnapIndex(drawing, size);
        setSheets(found);
        setGuess(units);
        setUnit(units.unit);
        setLayers(
          [...viewer.GetLayers(true)].sort((a, b) =>
            a.displayName.localeCompare(b.displayName, "es"),
          ),
        );
        setStatus("ready");
        // Varias láminas en el modelo: se abre la principal, no todo a la vez.
        if (found[0]) {
          const o = originRef.current;
          viewer.FitView(
            main!.minX - o.x,
            main!.maxX - o.x,
            main!.minY - o.y,
            main!.maxY - o.y,
            0.06,
          );
        }

        viewer.Subscribe("viewChanged", () => setFrame((n) => n + 1));
        viewer.Subscribe("pointermove", (event: { detail: { position: Point } }) => {
          if (toolRef.current === "none") return;
          const o = originRef.current;
          const raw = { x: event.detail.position.x + o.x, y: event.detail.position.y + o.y };
          const snap = snapRef.current?.nearest(raw, pixelsToDrawing(SNAP_PX));
          setHover({ point: snap ?? raw, snapped: Boolean(snap) });
        });
        viewer.Subscribe("pointerdown", (event: { detail: { domEvent: PointerEvent } }) => {
          downRef.current = { x: event.detail.domEvent.clientX, y: event.detail.domEvent.clientY };
        });
        viewer.Subscribe(
          "pointerup",
          (event: { detail: { domEvent: PointerEvent; position: Point } }) => {
            const down = downRef.current;
            downRef.current = null;
            const dom = event.detail.domEvent;
            // Arrastrar desplaza el plano; solo un clic quieto coloca un punto.
            if (!down || toolRef.current === "none" || dom.button !== 0) return;
            if (Math.hypot(dom.clientX - down.x, dom.clientY - down.y) > 4) return;
            const o = originRef.current;
            const raw = { x: event.detail.position.x + o.x, y: event.detail.position.y + o.y };
            const snap = snapRef.current?.nearest(raw, pixelsToDrawing(SNAP_PX));
            const next = [...draftRef.current, snap ?? raw];
            // Distancia: el segundo punto cierra la medición.
            if (toolRef.current === "distance" && next.length === 2) {
              setMeasurements((list) => [
                ...list,
                { id: Date.now(), kind: "distance", points: next, value: pathLength(next) },
              ]);
              setDraft([]);
            } else {
              setDraft(next);
            }
          },
        );
      })
      .catch((reason: unknown) => {
        if (disposed) return;
        setStatus("error");
        setError(
          reason instanceof Error && /webgl/i.test(reason.message)
            ? "Tu navegador no admite WebGL: descarga el plano para abrirlo en un programa CAD."
            : "No fue posible interpretar el plano. Descárgalo para abrirlo en un programa CAD.",
        );
      });

    return () => {
      disposed = true;
      viewerRef.current?.Destroy();
      viewerRef.current = null;
      setViewer(null);
      element.replaceChildren();
    };
  }, [url, pixelsToDrawing]);

  const closeArea = useCallback(() => {
    if (draft.length < 3) return;
    setMeasurements((list) => [
      ...list,
      { id: Date.now(), kind: "area", points: draft, value: polygonArea(draft) },
    ]);
    setDraft([]);
  }, [draft]);

  // Escape suelta lo que se está midiendo; Enter cierra el área.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDraft([]);
      if (event.key === "Enter" && tool === "area") closeArea();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tool, closeArea]);

  const chooseTool = (next: Tool) => {
    const chosen = tool === next ? "none" : next;
    // Al instante (no en el efecto): el primer clic en el plano ya mide.
    toolRef.current = chosen;
    draftRef.current = [];
    setTool(chosen);
    setDraft([]);
    setHover(null);
  };

  const changeTheme = (next: Theme) => {
    setTheme(next);
    viewerRef.current?.SetClearColor(THEME_COLOR[next]);
  };

  const toggleLayer = (name: string) => {
    setHidden((current) => {
      const next = new Set(current);
      const show = next.has(name);
      if (show) next.delete(name);
      else next.add(name);
      viewerRef.current?.ShowLayer(name, show);
      return next;
    });
  };

  const setAllLayers = (show: boolean) => {
    for (const layer of layers) viewerRef.current?.ShowLayer(layer.name, show);
    setHidden(show ? new Set() : new Set(layers.map((l) => l.name)));
  };

  const live = useMemo(() => {
    if (!draft.length || !hover) return null;
    const points = [...draft, hover.point];
    return tool === "area"
      ? formatArea(polygonArea(points), unit)
      : formatLength(distance(draft[draft.length - 1]!, hover.point), unit);
  }, [draft, hover, tool, unit]);

  const stroke = theme === "claro" ? "#0170ae" : "#7dd3fc";

  return (
    <div className="@container">
      <div className="grid gap-4 @3xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-2">
          <div
            role="toolbar"
            aria-label="Herramientas del plano"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-2 py-1.5"
          >
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-caption font-medium text-muted">Medir:</span>
              <ToolButton
                icon="straighten"
                label="Distancia"
                active={tool === "distance"}
                onClick={() => chooseTool("distance")}
              />
              <ToolButton
                icon="square_foot"
                label="Área"
                active={tool === "area"}
                onClick={() => chooseTool("area")}
              />
              {tool === "area" && draft.length >= 3 && (
                <button
                  type="button"
                  onClick={closeArea}
                  className="h-8 rounded-lg bg-accent-soft px-2 text-small font-medium text-accent-strong"
                >
                  Cerrar área
                </button>
              )}
            </div>
            <div className="flex items-center gap-1">
              <IconButton
                icon="fit_screen"
                label="Encuadrar la lámina"
                size="sm"
                onClick={() => fit(sheet)}
              />
              <button
                type="button"
                aria-pressed={theme === "oscuro"}
                onClick={() => changeTheme(theme === "claro" ? "oscuro" : "claro")}
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-small font-medium text-ink-soft hover:bg-canvas-sunken"
              >
                <Icon name={theme === "claro" ? "dark_mode" : "light_mode"} size={16} />
                {theme === "claro" ? "Fondo oscuro" : "Fondo claro"}
              </button>
            </div>
          </div>

          <div
            className={cn(
              "relative h-[70dvh] min-h-[420px] overflow-hidden rounded-panel border border-line",
              theme === "claro" ? "bg-canvas" : "bg-ink",
              tool !== "none" && "cursor-crosshair",
            )}
          >
            <div ref={container} className="absolute inset-0" aria-label="Plano CAD" role="img" />
            {status === "ready" && (
              <svg
                className="pointer-events-none absolute inset-0 h-full w-full"
                aria-hidden="true"
              >
                {measurements.map((m) => (
                  <Shape
                    key={m.id}
                    points={m.points}
                    closed={m.kind === "area"}
                    toCanvas={toCanvas}
                    color={stroke}
                  />
                ))}
                {draft.length > 0 && (
                  <Shape
                    points={hover ? [...draft, hover.point] : draft}
                    closed={tool === "area"}
                    toCanvas={toCanvas}
                    color={stroke}
                    dashed
                  />
                )}
                {hover && tool !== "none" && (
                  <circle
                    cx={toCanvas(hover.point).x}
                    cy={toCanvas(hover.point).y}
                    r={hover.snapped ? 6 : 3}
                    fill={hover.snapped ? "none" : stroke}
                    stroke={stroke}
                    strokeWidth={2}
                  />
                )}
              </svg>
            )}
            {live && hover && (
              <div
                className="pointer-events-none absolute rounded-md bg-surface px-2 py-0.5 text-caption font-semibold text-ink"
                style={{ left: toCanvas(hover.point).x + 12, top: toCanvas(hover.point).y + 12 }}
              >
                {live}
              </div>
            )}
            {status === "loading" && (
              <div className="absolute inset-0 grid place-items-center text-sm text-muted">
                <span className="flex items-center gap-2" role="status">
                  <Spinner />
                  {PHASE_LABEL[phase]}
                </span>
              </div>
            )}
            {status === "error" && (
              <div
                role="alert"
                className="absolute inset-0 grid place-items-center bg-surface/90 p-8 text-center text-sm text-ink"
              >
                {error}
              </div>
            )}
          </div>
          <p className="text-caption text-muted">
            {tool === "none"
              ? "Rueda para acercar, arrastrar para desplazar. Elige «Distancia» o «Área» para medir."
              : tool === "distance"
                ? "Haz clic en dos puntos: el círculo indica que engancha a un vértice. Esc cancela."
                : "Haz clic en cada vértice del área y pulsa «Cerrar área» (o Enter). Esc cancela."}
          </p>
        </div>

        <aside className="flex flex-col gap-3" aria-label="Panel del plano">
          {sheets.length > 1 && (
            <Panel title="Láminas" hint={`${sheets.length} dibujos en el modelo`}>
              <div className="flex flex-wrap gap-1.5">
                {sheets.map((_, index) => (
                  <Chip
                    key={index}
                    active={sheet === index}
                    onClick={() => {
                      setSheet(index);
                      fit(index);
                    }}
                  >
                    Lámina {index + 1}
                  </Chip>
                ))}
                <Chip
                  active={sheet === "todo"}
                  onClick={() => {
                    setSheet("todo");
                    fit("todo");
                  }}
                >
                  Ver todo
                </Chip>
              </div>
            </Panel>
          )}

          {guess && (
            <Panel title="Unidades del dibujo">
              <Select
                aria-label="Unidades del dibujo"
                value={unit}
                onChange={(event) => setUnit(event.target.value as UnitKey)}
                options={(Object.keys(UNITS) as UnitKey[]).map((key) => ({
                  value: key,
                  label: UNITS[key].label,
                }))}
              />
              <p className="mt-2 text-caption text-muted">{unitNote(guess)}</p>
            </Panel>
          )}

          <Panel
            title="Mediciones"
            hint={measurements.length ? undefined : "Aún no hay mediciones."}
          >
            {measurements.length > 0 && (
              <>
                <ol className="space-y-1 text-sm" aria-live="polite">
                  {measurements.map((m, index) => (
                    <li key={m.id} className="flex justify-between gap-2">
                      <span className="text-muted">
                        {m.kind === "distance" ? "Distancia" : "Área"} {index + 1}
                      </span>
                      <span className="font-semibold text-ink tabular-nums">
                        {m.kind === "distance"
                          ? formatLength(m.value, unit)
                          : formatArea(m.value, unit)}
                      </span>
                    </li>
                  ))}
                </ol>
                <button
                  type="button"
                  onClick={() => setMeasurements([])}
                  className="mt-2 text-caption font-semibold text-accent-strong hover:underline"
                >
                  Borrar mediciones
                </button>
              </>
            )}
          </Panel>

          {layers.length > 0 && (
            <Panel
              title="Capas"
              hint={`${layers.length - hidden.size} de ${layers.length} visibles`}
            >
              <div className="mb-2 flex gap-3 text-caption font-semibold text-accent-strong">
                <button
                  type="button"
                  onClick={() => setAllLayers(true)}
                  className="hover:underline"
                >
                  Mostrar todas
                </button>
                <button
                  type="button"
                  onClick={() => setAllLayers(false)}
                  className="hover:underline"
                >
                  Ocultar todas
                </button>
              </div>
              <ul
                className="max-h-72 space-y-0.5 overflow-y-auto pr-1"
                aria-label="Capas del plano"
              >
                {layers.map((layer) => (
                  <li key={layer.name}>
                    <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-small text-ink-soft hover:bg-canvas-sunken">
                      <input
                        type="checkbox"
                        checked={!hidden.has(layer.name)}
                        onChange={() => toggleLayer(layer.name)}
                      />
                      <span
                        aria-hidden="true"
                        className="h-3 w-3 shrink-0 rounded-sm border border-line"
                        style={{ backgroundColor: `#${layer.color.toString(16).padStart(6, "0")}` }}
                      />
                      <span className="truncate">{layer.displayName}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </aside>
      </div>
    </div>
  );
}

function unitNote(guess: UnitGuess): string {
  const label = UNITS[guess.unit].label;
  if (guess.source === "cotas") {
    const header = guess.headerUnit ? UNITS[guess.headerUnit].label : "sin unidad";
    return `La cabecera del archivo dice «${header}», pero sus ${guess.dimensions} cotas miden en ${label}: se usa ${label}.`;
  }
  if (guess.source === "cabecera") {
    return guess.dimensions >= 3
      ? `En ${label}, confirmado con ${guess.dimensions} cotas del plano.`
      : `En ${label}, según la cabecera del archivo.`;
  }
  return "El archivo no declara unidades: se supone metros. Cámbialas si no corresponden.";
}

function Shape({
  points,
  closed,
  toCanvas,
  color,
  dashed,
}: {
  points: Point[];
  closed: boolean;
  toCanvas: (p: Point) => Point;
  color: string;
  dashed?: boolean;
}) {
  const screen = points.map(toCanvas);
  const d = screen.map((p) => `${p.x},${p.y}`).join(" ");
  return (
    <g>
      {closed && screen.length >= 3 ? (
        <polygon
          points={d}
          fill={color}
          fillOpacity={0.12}
          stroke={color}
          strokeWidth={2}
          strokeDasharray={dashed ? "6 4" : undefined}
        />
      ) : (
        <polyline
          points={d}
          fill="none"
          stroke={color}
          strokeWidth={2}
          strokeDasharray={dashed ? "6 4" : undefined}
        />
      )}
      {screen.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={3.5} fill={color} />
      ))}
    </g>
  );
}
