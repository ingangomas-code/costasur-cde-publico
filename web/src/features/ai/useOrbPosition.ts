import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";

/** El orbe del asistente: una esfera con los verdes y azules de la marca. */
export const ORB_WIDTH = 52;
export const ORB_HEIGHT = 52;
const MARGIN = 16;
/** La pizarra no tapa la barra superior (64 px) de la aplicación. */
const TOP_RESERVED = 76;
const KEY = "cde-asistente-orbe";

/** Posición del orbe medida desde la esquina inferior derecha (sigue anclado al redimensionar). */
interface Offset {
  right: number;
  bottom: number;
}

const DEFAULT: Offset = { right: 24, bottom: 24 };

function readOffset(): Offset {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as Offset | null;
    if (saved && Number.isFinite(saved.right) && Number.isFinite(saved.bottom)) return saved;
  } catch {
    // Preferencia local no disponible: esquina por defecto.
  }
  return DEFAULT;
}

function saveOffset(offset: Offset) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(offset));
  } catch {
    // Sin almacenamiento local: la posición dura hasta recargar.
  }
}

function viewport() {
  return { width: window.innerWidth, height: window.innerHeight };
}

/** Mantiene el orbe dentro de la ventana. */
function clamp(offset: Offset, view = viewport()): Offset {
  const maxRight = Math.max(MARGIN, view.width - ORB_WIDTH - MARGIN);
  const maxBottom = Math.max(MARGIN, view.height - ORB_HEIGHT - MARGIN);
  return {
    right: Math.min(Math.max(offset.right, MARGIN), maxRight),
    bottom: Math.min(Math.max(offset.bottom, MARGIN), maxBottom),
  };
}

/**
 * El orbe se arrastra a cualquier punto de la pantalla para no tapar lo que se está viendo; la
 * posición se recuerda en este navegador. Un clic sin arrastre lo abre o lo cierra.
 */
export function useOrbPosition(onClick: () => void) {
  const [offset, setOffset] = useState<Offset>(() => clamp(readOffset()));
  const [view, setView] = useState(viewport);
  const drag = useRef<{ x: number; y: number; start: Offset; moved: boolean } | null>(null);
  const justDragged = useRef(false);

  useEffect(() => {
    const onResize = () => {
      setView(viewport());
      setOffset((o) => clamp(o));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0) return;
      drag.current = { x: event.clientX, y: event.clientY, start: offset, moved: false };
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    [offset],
  );

  const onPointerMove = useCallback((event: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = event.clientX - d.x;
    const dy = event.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    d.moved = true;
    setOffset(clamp({ right: d.start.right - dx, bottom: d.start.bottom - dy }));
  }, []);

  const onPointerUp = useCallback(() => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) {
      justDragged.current = true;
      setOffset((o) => {
        saveOffset(o);
        return o;
      });
    }
  }, []);

  const handleClick = useCallback(() => {
    // Un arrastre termina con un clic del navegador: ese no abre ni cierra.
    if (justDragged.current) {
      justDragged.current = false;
      return;
    }
    onClick();
  }, [onClick]);

  // Esquina superior izquierda del orbe, en píxeles de la ventana.
  const x = view.width - offset.right - ORB_WIDTH;
  const y = view.height - offset.bottom - ORB_HEIGHT;

  return {
    style: { right: offset.right, bottom: offset.bottom, width: ORB_WIDTH, height: ORB_HEIGHT },
    orb: { x, y },
    view,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onClick: handleClick },
  };
}

/**
 * Dónde se abre la pizarra: del lado del orbe que tenga más espacio (arriba o abajo) y alineada
 * con su borde, sin salirse de la ventana. Nunca empuja ni tapa el diseño de la página: flota.
 */
export function boardPlacement(
  orb: { x: number; y: number },
  view: { width: number; height: number },
) {
  const gap = 12;
  const width = Math.min(420, view.width - 2 * MARGIN);
  const above = orb.y + ORB_HEIGHT / 2 > view.height / 2;
  const room = above
    ? orb.y - gap - TOP_RESERVED
    : view.height - (orb.y + ORB_HEIGHT + gap) - MARGIN;
  const height = Math.max(260, Math.min(620, room));
  const alignRight = orb.x + ORB_WIDTH / 2 > view.width / 2;
  const left = alignRight
    ? Math.max(MARGIN, orb.x + ORB_WIDTH - width)
    : Math.min(orb.x, view.width - width - MARGIN);
  const top = above
    ? Math.max(TOP_RESERVED, orb.y - gap - height)
    : Math.min(orb.y + ORB_HEIGHT + gap, view.height - height - MARGIN);
  return {
    style: { left, top, width, height },
    origin: `${alignRight ? "right" : "left"} ${above ? "bottom" : "top"}`,
  };
}
