import { useId, type FormEvent, type ReactNode } from "react";
import { Button, Modal, type ButtonVariant } from "../../../ui";

interface ActionDialogProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  variant?: ButtonVariant;
  busy: boolean;
  /** Deshabilita confirmar mientras falte un dato obligatorio. */
  invalid?: boolean;
  onClose: () => void;
  onConfirm: () => void;
  children?: ReactNode;
}

/** Confirmación de una acción de obra con los campos que la BD exige (motivo, fecha…). */
export function ActionDialog({
  open,
  title,
  description,
  confirmLabel,
  variant = "primary",
  busy,
  invalid,
  onClose,
  onConfirm,
  children,
}: ActionDialogProps) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!invalid && !busy) onConfirm();
  };
  const formId = useId();

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button type="submit" form={formId} variant={variant} loading={busy} disabled={invalid}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-4">
        {children}
      </form>
    </Modal>
  );
}
