import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface Tip {
  text: string;
  /** Centro horizontal del elemento. */
  x: number;
  /** Borde de referencia: debajo del elemento, o encima si no cabe. */
  y: number;
  above: boolean;
  /** Dónde se dibuja: un diálogo abierto o la pantalla completa tapan el resto de la página. */
  host: HTMLElement;
}

const DELAY_MS = 350;
const GAP = 6;
const EDGE = 8;

/**
 * Nombre de los botones de solo icono al pasar el puntero (o al llegar con el teclado). Cualquier
 * elemento con `data-tip` lo muestra; IconButton lo pone solo. Una sola capa para toda la app,
 * fija sobre la página: ningún contenedor con overflow lo recorta.
 */
export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);

  useEffect(() => {
    let timer: number | undefined;
    let current: HTMLElement | null = null;

    const show = (element: HTMLElement) => {
      const text = element.dataset.tip;
      if (!text || !element.isConnected) return;
      const rect = element.getBoundingClientRect();
      const above = rect.bottom + GAP + 32 > window.innerHeight;
      setTip({
        text,
        x: rect.left + rect.width / 2,
        y: above ? rect.top - GAP : rect.bottom + GAP,
        above,
        host: hostOf(element),
      });
    };
    const hide = () => {
      window.clearTimeout(timer);
      current = null;
      setTip(null);
    };
    const enter = (element: HTMLElement | null, delay: number) => {
      if (element === current) return;
      window.clearTimeout(timer);
      setTip(null);
      current = element;
      if (element) timer = window.setTimeout(() => show(element), delay);
    };

    const onOver = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      enter((event.target as Element | null)?.closest<HTMLElement>("[data-tip]") ?? null, DELAY_MS);
    };
    const onOut = (event: PointerEvent) => {
      if (!event.relatedTarget) hide();
    };
    const onFocus = (event: FocusEvent) => {
      const element = (event.target as Element | null)?.closest<HTMLElement>("[data-tip]") ?? null;
      if (element?.matches(":focus-visible")) enter(element, 0);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };

    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointerout", onOut);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", hide);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerout", onOut);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, []);

  // Que no se salga por los lados de la ventana.
  useLayoutEffect(() => {
    if (!tip || !box.current) return;
    const rect = box.current.getBoundingClientRect();
    const left = tip.x - rect.width / 2;
    const right = tip.x + rect.width / 2;
    setShift(
      left < EDGE
        ? EDGE - left
        : right > window.innerWidth - EDGE
          ? window.innerWidth - EDGE - right
          : 0,
    );
  }, [tip]);

  if (!tip) return null;
  return createPortal(
    <div
      ref={box}
      role="tooltip"
      className="pointer-events-none fixed z-[70] rounded-control bg-ink px-2 py-1 text-caption font-medium whitespace-nowrap text-white shadow-e2"
      style={{
        left: tip.x + shift,
        top: tip.y,
        transform: tip.above ? "translate(-50%, -100%)" : "translate(-50%, 0)",
      }}
    >
      {tip.text}
    </div>,
    tip.host,
  );
}

/** Un diálogo abierto o un elemento a pantalla completa tapan el resto: el nombre va dentro. */
function hostOf(element: HTMLElement): HTMLElement {
  const dialog = element.closest<HTMLElement>("dialog[open]");
  if (dialog) return dialog;
  const full = document.fullscreenElement;
  if (full instanceof HTMLElement && full.contains(element)) return full;
  return document.body;
}
