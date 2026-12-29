import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type * as THREE from "three";
import { cn, Icon, IconButton, Spinner } from "../../../ui";
import { Chip, Panel, ToolButton } from "../ViewerParts";
import { elementsByStorey, fitDistance, formatProperty, ifcLabel, type BimData } from "./bimLogic";

interface IfcViewerProps {
  modelUrl: string;
  dataUrl: string;
}

type Tool = "select" | "measure";
type Theme = "claro" | "oscuro";

interface Measure {
  id: number;
  a: THREE.Vector3;
  b: THREE.Vector3;
  meters: number;
}

/** Lo que el componente necesita de la escena de three.js entre renders. */
interface Stage {
  three: typeof THREE;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: { target: THREE.Vector3; update: () => void; dispose: () => void };
  root: THREE.Group;
  byGuid: Map<string, THREE.Object3D>;
  measures: THREE.Group;
  bounds: THREE.Box3;
  /** Piso real de cada nivel (Y mínima de sus elementos), en coordenadas de la escena. */
  floorY: Map<string, number>;
  highlight: THREE.Material;
  original: Map<THREE.Mesh, THREE.Material | THREE.Material[]>;
}

const BACKGROUND: Record<Theme, number> = { claro: 0xf1f5f9, oscuro: 0x0f172a };
const METERS = new Intl.NumberFormat("es-DO", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Visor de modelos IFC (three.js): el modelo que el servidor convirtió (GLB) y los datos de
 * cada elemento. Niveles, propiedades del elemento, corte horizontal por nivel y medición de
 * distancias en metros. Misma barra y panel lateral que los demás visores del CDE.
 */
export default function IfcViewer({ modelUrl, dataUrl }: IfcViewerProps) {
  const container = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const downRef = useRef<{ x: number; y: number } | null>(null);

  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [progress, setProgress] = useState<number | null>(null);
  const [data, setData] = useState<BimData | null>(null);
  const [hiddenStoreys, setHiddenStoreys] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [pending, setPending] = useState<THREE.Vector3 | null>(null);
  const [measures, setMeasures] = useState<Measure[]>([]);
  const [cut, setCut] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>("claro");
  const [, setFrame] = useState(0);

  // La escena en el estado: las etiquetas de las medidas la usan al renderizar.
  const [stage, setStage] = useState<Stage | null>(null);

  const groups = useMemo(
    () => (data ? elementsByStorey(data) : new Map<string, string[]>()),
    [data],
  );

  const fitTo = useCallback((view: "3d" | "planta") => {
    const stage = stageRef.current;
    if (!stage) return;
    const box = new stage.three.Box3();
    stage.root.traverse((o) => {
      if (o.visible && (o as THREE.Mesh).isMesh) box.expandByObject(o);
    });
    if (box.isEmpty()) box.copy(stage.bounds);
    const center = box.getCenter(new stage.three.Vector3());
    const size = box.getSize(new stage.three.Vector3()).length();
    const distanceToFit = fitDistance(size, stage.camera.fov);
    const direction =
      view === "planta"
        ? new stage.three.Vector3(0, 1, 0.0001)
        : new stage.three.Vector3(1, 0.8, 1).normalize();
    stage.camera.position.copy(center.clone().add(direction.multiplyScalar(distanceToFit)));
    stage.camera.near = Math.max(distanceToFit / 1000, 0.01);
    stage.camera.far = distanceToFit * 20;
    stage.camera.updateProjectionMatrix();
    stage.controls.target.copy(center);
    stage.controls.update();
  }, []);

  // Carga: datos y modelo en paralelo, una vez por URL.
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let disposed = false;
    let observer: ResizeObserver | null = null;

    (async () => {
      const [three, { GLTFLoader }, { OrbitControls }, bim] = await Promise.all([
        import("three"),
        import("three/examples/jsm/loaders/GLTFLoader.js"),
        import("three/examples/jsm/controls/OrbitControls.js"),
        fetch(dataUrl, { credentials: "include" }).then((r) => {
          if (!r.ok) throw new Error("datos");
          return r.json() as Promise<BimData>;
        }),
      ]);
      if (disposed) return;

      const renderer = new three.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(element.clientWidth, element.clientHeight);
      renderer.setClearColor(BACKGROUND.claro);
      renderer.localClippingEnabled = false;
      element.appendChild(renderer.domElement);

      const scene = new three.Scene();
      const camera = new three.PerspectiveCamera(
        45,
        element.clientWidth / element.clientHeight,
        0.1,
        5000,
      );
      scene.add(new three.HemisphereLight(0xffffff, 0x94a3b8, 1.6));
      const sun = new three.DirectionalLight(0xffffff, 1.4);
      sun.position.set(40, 80, 30);
      scene.add(sun);
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.screenSpacePanning = true;

      const gltf = await new GLTFLoader().loadAsync(modelUrl, (event) => {
        if (!disposed && event.total) setProgress(Math.round((event.loaded / event.total) * 100));
      });
      if (disposed) {
        renderer.dispose();
        return;
      }
      const root = gltf.scene;
      // Modelos con coordenadas reales grandes: se centran para no perder precisión.
      const bounds = new three.Box3().setFromObject(root);
      const center = bounds.getCenter(new three.Vector3());
      root.position.sub(new three.Vector3(center.x, bounds.min.y, center.z));
      root.updateMatrixWorld(true);
      bounds.setFromObject(root);
      scene.add(root);

      const byGuid = new Map<string, THREE.Object3D>();
      root.traverse((object) => {
        if (object.name && bim.elements[object.name]) byGuid.set(object.name, object);
      });
      const floorY = new Map<string, number>();
      for (const [storey, guids] of elementsByStorey(bim)) {
        const box = new three.Box3();
        for (const guid of guids) {
          const object = byGuid.get(guid);
          if (object) box.expandByObject(object);
        }
        if (!box.isEmpty()) floorY.set(storey, box.min.y);
      }

      const measuresGroup = new three.Group();
      scene.add(measuresGroup);
      const loaded: Stage = {
        three,
        renderer,
        scene,
        camera,
        controls,
        root,
        byGuid,
        measures: measuresGroup,
        bounds,
        floorY,
        highlight: new three.MeshStandardMaterial({
          color: 0x0189d3,
          emissive: 0x0189d3,
          emissiveIntensity: 0.35,
        }),
        original: new Map(),
      };
      stageRef.current = loaded;
      setStage(loaded);
      setData(bim);
      setStatus("ready");
      fitTo("3d");

      renderer.setAnimationLoop(() => {
        controls.update();
        renderer.render(scene, camera);
      });
      controls.addEventListener("change", () => setFrame((n) => n + 1));
      observer = new ResizeObserver(() => {
        const width = element.clientWidth;
        const height = element.clientHeight;
        if (!width || !height) return;
        renderer.setSize(width, height);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      });
      observer.observe(element);
    })().catch(() => {
      if (!disposed) setStatus("error");
    });

    return () => {
      disposed = true;
      observer?.disconnect();
      const stage = stageRef.current;
      if (stage) {
        stage.renderer.setAnimationLoop(null);
        stage.controls.dispose();
        stage.renderer.dispose();
        stage.scene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (mesh.isMesh) {
            mesh.geometry.dispose();
            const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const material of materials) material.dispose();
          }
        });
      }
      stageRef.current = null;
      setStage(null);
      element.replaceChildren();
    };
  }, [modelUrl, dataUrl, fitTo]);

  /** Punto 3D bajo el cursor y el elemento (GUID) que lo contiene. */
  const pick = useCallback((clientX: number, clientY: number) => {
    const stage = stageRef.current;
    const element = container.current;
    if (!stage || !element) return null;
    const rect = element.getBoundingClientRect();
    const pointer = new stage.three.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const raycaster = new stage.three.Raycaster();
    raycaster.setFromCamera(pointer, stage.camera);
    const planes = stage.renderer.clippingPlanes;
    const hit = raycaster
      .intersectObject(stage.root, true)
      .find((h) => isVisible(h.object) && planes.every((p) => p.distanceToPoint(h.point) >= 0));
    if (!hit) return null;
    let object: THREE.Object3D | null = hit.object;
    while (object && !stage.byGuid.has(object.name)) object = object.parent;
    return { point: hit.point.clone(), guid: object?.name ?? null };
  }, []);

  const select = useCallback((guid: string | null) => {
    if (stageRef.current) highlightElement(stageRef.current, guid);
    setSelected(guid);
  }, []);

  const addMeasure = useCallback((a: THREE.Vector3, b: THREE.Vector3) => {
    if (stageRef.current) addMeasureLine(stageRef.current, a, b);
    setMeasures((list) => [...list, { id: Date.now(), a, b, meters: a.distanceTo(b) }]);
  }, []);

  const onPointerDown = (event: React.PointerEvent) => {
    downRef.current = { x: event.clientX, y: event.clientY };
  };
  const onPointerUp = (event: React.PointerEvent) => {
    const down = downRef.current;
    downRef.current = null;
    // Arrastrar gira el modelo; solo un clic quieto selecciona o mide.
    if (
      !down ||
      event.button !== 0 ||
      Math.hypot(event.clientX - down.x, event.clientY - down.y) > 4
    )
      return;
    const hit = pick(event.clientX, event.clientY);
    if (tool === "select") {
      select(hit?.guid ?? null);
      return;
    }
    if (!hit) return;
    if (pending) {
      addMeasure(pending, hit.point);
      setPending(null);
    } else {
      setPending(hit.point);
    }
  };

  const toggleStorey = (storey: string) => {
    const show = hiddenStoreys.has(storey);
    if (stageRef.current) setElementsVisible(stageRef.current, groups.get(storey) ?? [], show);
    setHiddenStoreys((current) => {
      const next = new Set(current);
      if (show) next.delete(storey);
      else next.add(storey);
      return next;
    });
  };

  const cutAt = (storey: string | null) => {
    setCut(storey);
    if (stageRef.current) applyCut(stageRef.current, storey);
  };

  const changeTheme = (next: Theme) => {
    setTheme(next);
    stageRef.current?.renderer.setClearColor(BACKGROUND[next]);
  };

  const clearMeasures = () => {
    if (stageRef.current) clearMeasureLines(stageRef.current);
    setMeasures([]);
    setPending(null);
  };

  /** Posición en pantalla de un punto 3D (para las etiquetas de las medidas). */
  const label = (point: THREE.Vector3) => {
    if (!stage) return null;
    const projected = point.clone().project(stage.camera);
    if (projected.z > 1) return null;
    const canvas = stage.renderer.domElement;
    return {
      x: ((projected.x + 1) / 2) * canvas.clientWidth,
      y: ((1 - projected.y) / 2) * canvas.clientHeight,
    };
  };

  const element = selected && data ? data.elements[selected] : null;
  const storeyName = (guid: string | null) =>
    data?.storeys.find((s) => s.guid === guid)?.name ?? "Sin nivel";

  return (
    <div className="@container">
      <div className="grid gap-4 @3xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-2">
          <div
            role="toolbar"
            aria-label="Herramientas del modelo"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-2 py-1.5"
          >
            <div className="flex flex-wrap items-center gap-1">
              <ToolButton
                icon="touch_app"
                label="Seleccionar"
                active={tool === "select"}
                onClick={() => {
                  setTool("select");
                  setPending(null);
                }}
              />
              <ToolButton
                icon="straighten"
                label="Medir distancia"
                active={tool === "measure"}
                onClick={() => {
                  setTool("measure");
                  select(null);
                }}
              />
            </div>
            <div className="flex items-center gap-1">
              <IconButton
                icon="view_in_ar"
                label="Vista 3D"
                size="sm"
                onClick={() => fitTo("3d")}
              />
              <IconButton
                icon="crop_free"
                label="Vista en planta"
                size="sm"
                onClick={() => fitTo("planta")}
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
              theme === "claro" ? "bg-canvas-sunken" : "bg-ink",
              tool === "measure" && "cursor-crosshair",
            )}
          >
            <div
              ref={container}
              className="absolute inset-0"
              role="img"
              aria-label="Modelo BIM en 3D"
              onPointerDown={onPointerDown}
              onPointerUp={onPointerUp}
            />
            {status === "ready" &&
              measures.map((m) => {
                const at = label(m.a.clone().add(m.b).multiplyScalar(0.5));
                return at ? (
                  <span
                    key={m.id}
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-md bg-surface px-2 py-0.5 text-caption font-semibold text-ink"
                    style={{ left: at.x, top: at.y }}
                  >
                    {METERS.format(m.meters)} m
                  </span>
                ) : null;
              })}
            {status === "loading" && (
              <div className="absolute inset-0 grid place-items-center text-sm text-muted">
                <span className="flex items-center gap-2" role="status">
                  <Spinner />
                  {progress === null ? "Cargando el modelo…" : `Cargando el modelo… ${progress} %`}
                </span>
              </div>
            )}
            {status === "error" && (
              <div
                role="alert"
                className="absolute inset-0 grid place-items-center bg-surface/90 p-8 text-center text-sm text-ink"
              >
                No fue posible abrir el modelo. Descárgalo para abrirlo en tu programa BIM.
              </div>
            )}
          </div>
          <p className="text-caption text-muted">
            {tool === "select"
              ? "Arrastra para girar, rueda para acercar, botón derecho para desplazar. Haz clic en un elemento para ver sus datos."
              : pending
                ? "Haz clic en el segundo punto."
                : "Haz clic en dos puntos del modelo para medir la distancia entre ellos."}
          </p>
        </div>

        <aside className="flex flex-col gap-3" aria-label="Panel del modelo">
          {element && selected && (
            <Panel title={element.n || ifcLabel(element.t)} hint={ifcLabel(element.t)}>
              <dl className="space-y-1 text-small">
                <Row label="Nivel" value={storeyName(element.s)} />
                <Row label="Clase IFC" value={element.t} />
                <Row label="GUID" value={selected} />
              </dl>
              {Object.entries(element.p).map(([pset, values]) => (
                <details key={pset} className="mt-2">
                  <summary className="cursor-pointer text-caption font-semibold text-ink-soft">
                    {pset}
                  </summary>
                  <dl className="mt-1 space-y-0.5 text-caption">
                    {Object.entries(values).map(([key, value]) => (
                      <Row key={key} label={key} value={formatProperty(value)} />
                    ))}
                  </dl>
                </details>
              ))}
            </Panel>
          )}

          {data && (
            <Panel title="Niveles" hint={`${data.storeys.length} niveles`}>
              <ul className="space-y-0.5" aria-label="Niveles del modelo">
                {data.storeys.map((storey) => (
                  <li key={storey.guid} className="flex items-center justify-between gap-2">
                    <label className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-small text-ink-soft hover:bg-canvas-sunken">
                      <input
                        type="checkbox"
                        checked={!hiddenStoreys.has(storey.guid)}
                        onChange={() => toggleStorey(storey.guid)}
                      />
                      <span className="truncate">{storey.name}</span>
                      <span className="text-caption text-muted">
                        {groups.get(storey.guid)?.length ?? 0}
                      </span>
                    </label>
                    <button
                      type="button"
                      aria-pressed={cut === storey.guid}
                      onClick={() => cutAt(cut === storey.guid ? null : storey.guid)}
                      className={cn(
                        "shrink-0 rounded-lg px-2 py-0.5 text-caption font-medium",
                        cut === storey.guid
                          ? "bg-accent-soft text-accent-strong"
                          : "text-accent-strong hover:underline",
                      )}
                    >
                      {cut === storey.guid ? "Quitar corte" : "Cortar"}
                    </button>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          <Panel title="Mediciones" hint={measures.length ? undefined : "Aún no hay mediciones."}>
            {measures.length > 0 && (
              <>
                <ol className="space-y-1 text-sm" aria-live="polite">
                  {measures.map((m, index) => (
                    <li key={m.id} className="flex justify-between gap-2">
                      <span className="text-muted">Distancia {index + 1}</span>
                      <span className="font-semibold text-ink tabular-nums">
                        {METERS.format(m.meters)} m
                      </span>
                    </li>
                  ))}
                </ol>
                <button
                  type="button"
                  onClick={clearMeasures}
                  className="mt-2 text-caption font-semibold text-accent-strong hover:underline"
                >
                  Borrar mediciones
                </button>
              </>
            )}
          </Panel>

          {data && (
            <Panel title="Modelo">
              <div className="flex flex-wrap gap-1.5">
                <Chip active={false} onClick={() => fitTo("3d")}>
                  Encuadrar
                </Chip>
              </div>
              <p className="mt-2 text-caption text-muted">
                {Object.keys(data.elements).length} elementos · esquema {data.schema}. Medidas en
                metros del modelo.
              </p>
            </Panel>
          )}
        </aside>
      </div>
    </div>
  );
}

function isVisible(object: THREE.Object3D): boolean {
  let current: THREE.Object3D | null = object;
  while (current) {
    if (!current.visible) return false;
    current = current.parent;
  }
  return true;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 text-right break-words text-ink">{value}</dd>
    </div>
  );
}

// ---------------------------------------------------------------- Cambios sobre la escena
// Fuera del componente: mutan objetos de three.js, no estado de React.

function highlightElement(stage: Stage, guid: string | null) {
  for (const [mesh, material] of stage.original) mesh.material = material;
  stage.original.clear();
  if (!guid) return;
  stage.byGuid.get(guid)?.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      stage.original.set(mesh, mesh.material);
      mesh.material = stage.highlight;
    }
  });
}

function setElementsVisible(stage: Stage, guids: string[], visible: boolean) {
  for (const guid of guids) {
    const object = stage.byGuid.get(guid);
    if (object) object.visible = visible;
  }
}

/** Corte horizontal a 1,20 m sobre el piso del nivel: se ve su planta. Sin nivel, sin corte. */
function applyCut(stage: Stage, storey: string | null) {
  const floor = storey ? stage.floorY.get(storey) : undefined;
  stage.renderer.clippingPlanes =
    floor === undefined
      ? []
      : [new stage.three.Plane(new stage.three.Vector3(0, -1, 0), floor + 1.2)];
}

function addMeasureLine(stage: Stage, a: THREE.Vector3, b: THREE.Vector3) {
  const geometry = new stage.three.BufferGeometry().setFromPoints([a, b]);
  const line = new stage.three.Line(
    geometry,
    new stage.three.LineBasicMaterial({ color: 0x0170ae, depthTest: false }),
  );
  line.renderOrder = 10;
  stage.measures.add(line);
}

function clearMeasureLines(stage: Stage) {
  stage.measures.clear();
}
