import { useSession } from "../../lib/session";

/**
 * ¿La persona gestiona la obra (Control de Obras o Administración)? Solo decide qué botones se
 * muestran; la BD (app.is_control) exige además la membresía en el expediente.
 */
export function useCanManageWorks(): boolean {
  const session = useSession();
  return session.hasRole("control_obras") || session.hasRole("admin_general");
}
