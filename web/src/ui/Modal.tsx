import { useEffect, useId, useRef, type ReactNode } from "react";
import { cn } from "./cn";
import { IconButton } from "./IconButton";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  /** Botones del pie (Cancelar / Confirmar). */
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
}

const SIZES = { sm: "max-w-md", md: "max-w-lg", lg: "max-w-3xl" };

/**
 * Diálogo modal sobre <dialog> nativo: atrapa el foco, cierra con Escape, devuelve el foco
 * al control que lo abrió y deja el resto de la página inerte.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
}: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    } else if (!open && dialog.open) {
      if (typeof dialog.close === "function") dialog.close();
      else dialog.removeAttribute("open");
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // Clic en el fondo (fuera de la caja) cierra.
        if (event.target === ref.current) onClose();
      }}
      className={cn(
        "m-auto w-[calc(100%-2rem)] rounded-dialog border-0 bg-surface p-0 text-ink-soft shadow-e2",
        "open:animate-enter",
        SIZES[size],
      )}
    >
      {open && (
        <div className="flex max-h-[85dvh] flex-col">
          <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-3 sm:px-7">
            <div>
              <h2 id={titleId} className="font-title text-title text-ink">
                {title}
              </h2>
              {description && (
                <p id={descriptionId} className="mt-1 text-body text-muted">
                  {description}
                </p>
              )}
            </div>
            <IconButton icon="close" label="Cerrar" size="sm" onClick={onClose} />
          </div>
          <div className="overflow-y-auto px-6 py-3 sm:px-7">{children}</div>
          {footer && (
            <div className="flex flex-wrap justify-end gap-2 px-6 pt-4 pb-6 sm:px-7">{footer}</div>
          )}
        </div>
      )}
    </dialog>
  );
}
