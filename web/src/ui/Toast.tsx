import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "./cn";
import { Icon } from "./Icon";
import { IconButton } from "./IconButton";
import { ToastContext, type ToastInput, type ToastTone } from "./toast-context";

interface ToastItem extends ToastInput {
  id: number;
}

const TONES: Record<ToastTone, { icon: string; classes: string }> = {
  success: { icon: "check_circle", classes: "text-accent-mid" },
  error: { icon: "error", classes: "text-danger-line" },
  info: { icon: "info", classes: "text-brand-blue-soft" },
  warning: { icon: "warning", classes: "text-warning-line" },
};

/**
 * Avisos efímeros (sustituyen a alert()). Región aria-live para lectores de pantalla.
 * `resetKey` (la persona de la sesión): al cambiar, los avisos de la sesión anterior se quitan.
 */
export function ToastProvider({ children, resetKey }: { children: ReactNode; resetKey?: string }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  // Ajuste durante el render (sin efecto): otra persona, sin avisos de la anterior.
  const [lastKey, setLastKey] = useState(resetKey);
  if (resetKey !== lastKey) {
    setLastKey(resetKey);
    setToasts([]);
  }

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const show = useCallback(
    (input: ToastInput) => {
      const id = nextId.current++;
      setToasts((current) => [...current.slice(-3), { ...input, id }]);
      const duration = input.duration ?? (input.tone === "error" ? 8000 : 4500);
      if (duration > 0) window.setTimeout(() => dismiss(id), duration);
      return id;
    },
    [dismiss],
  );

  const value = useMemo(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-relevant="additions"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2 p-4 sm:items-end"
      >
        {toasts.map((toast) => {
          const tone = TONES[toast.tone ?? "info"];
          return (
            <div
              key={toast.id}
              role={toast.tone === "error" ? "alert" : "status"}
              className="pointer-events-auto flex w-full max-w-sm animate-enter items-start gap-3 rounded-panel bg-ink p-3.5 text-white shadow-e2"
            >
              <Icon name={tone.icon} filled className={cn("mt-0.5", tone.classes)} />
              <div className="min-w-0 flex-1">
                <p className="text-label text-white">{toast.title}</p>
                {toast.description && (
                  <p className="mt-0.5 text-body text-white/70">{toast.description}</p>
                )}
              </div>
              <IconButton
                icon="close"
                label="Descartar aviso"
                size="sm"
                tone="onDark"
                onClick={() => dismiss(toast.id)}
              />
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
