import { useState, type ReactNode } from "react";
import { Button, type ButtonSize, type ButtonVariant } from "./Button";
import { Modal } from "./Modal";

interface ConfirmButtonProps {
  /** Texto del botón que abre la confirmación. */
  children: ReactNode;
  /** Nombre accesible del botón, si el texto visible no basta. */
  ariaLabel?: string;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  /** Campos dentro del diálogo (motivo, recibo…). */
  body?: ReactNode;
  /** Falso mientras los campos del diálogo no estén completos. */
  canConfirm?: boolean;
  /** Devuelve una promesa: el diálogo se cierra al terminar bien y sigue abierto si falla. */
  onConfirm: () => Promise<unknown>;
  pending?: boolean;
  variant?: ButtonVariant;
  confirmVariant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  icon?: string;
}

/**
 * Botón para acciones que no se deshacen (registrar un pago, retirar, desistir): primero pide
 * confirmación en un diálogo que dice qué va a pasar.
 */
export function ConfirmButton({
  children,
  ariaLabel,
  title,
  description,
  confirmLabel,
  body,
  canConfirm = true,
  onConfirm,
  pending,
  variant = "ghost",
  confirmVariant = "primary",
  size = "sm",
  disabled,
  icon,
}: ConfirmButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size={size}
        variant={variant}
        icon={icon}
        aria-label={ariaLabel}
        disabled={disabled || pending}
        onClick={() => setOpen(true)}
      >
        {children}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        description={description}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant={confirmVariant}
              disabled={!canConfirm || pending}
              onClick={() =>
                void onConfirm().then(
                  () => setOpen(false),
                  () => undefined,
                )
              }
            >
              {pending ? "Un momento…" : confirmLabel}
            </Button>
          </>
        }
      >
        {body}
      </Modal>
    </>
  );
}
