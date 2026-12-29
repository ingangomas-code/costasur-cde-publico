import { errorMessage } from "../../lib/api";
import { useToast } from "../../ui";

/** Avisos de las acciones de obra: éxito con el resultado y error con el mensaje de la BD. */
export function useNotify() {
  const toast = useToast();
  return {
    success: (title: string, description?: string) =>
      toast.show({ tone: "success", title, description }),
    error: (error: unknown, title = "No fue posible guardar el cambio") =>
      toast.show({ tone: "error", title, description: errorMessage(error) }),
  };
}
