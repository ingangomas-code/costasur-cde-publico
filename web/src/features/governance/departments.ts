import type { GovernanceUser, RoleKey } from "@cde/shared";

/*
 * La API no expone un listado de departamentos: se derivan de los roles reales que devuelve
 * /api/governance/users (id + slug). Los nombres siguen los de la BD (seed de departamentos).
 */

export const DEPARTMENT_LABELS: Record<string, string> = {
  arquitectura: "Arquitectura / Revisión Técnica",
  control_obras: "Control de Obras",
  legal: "Legal",
  electrica: "Electricidad",
  hidrosanitaria: "Hidrosanitaria",
  paisajismo: "Paisajismo",
  mensura: "Mensura",
  seguridad: "Seguridad y Guardianes",
};

/** Qué hace cada departamento (textos del MVP, sin métricas inventadas). */
export const DEPARTMENT_FOCUS: Record<string, string> = {
  arquitectura: "Revisión de anteproyectos y planos técnicos.",
  control_obras: "Supervisión física, solicitudes de inicio de obra e inspecciones.",
  legal: "Validaciones legales y verificación de propietarios.",
  electrica: "Revisión de planos y criterios eléctricos.",
  hidrosanitaria: "Revisión de redes hidrosanitarias.",
  paisajismo: "Revisión de paisajismo y áreas exteriores.",
  mensura: "Revisión topográfica y deslindes.",
  seguridad: "Control de accesos y seguridad de obra.",
};

export interface DepartmentRef {
  id: string;
  slug: string;
  label: string;
}

export function departmentLabel(slug: string | null | undefined): string {
  if (!slug) return "Sin departamento";
  return DEPARTMENT_LABELS[slug] ?? slug.replaceAll("_", " ");
}

/** Departamentos conocidos (por id) a partir de los roles de los usuarios. */
export function departmentsFromUsers(users: readonly GovernanceUser[]): DepartmentRef[] {
  const found = new Map<string, DepartmentRef>();
  for (const user of users) {
    for (const role of user.roles) {
      if (role.department_id && role.department_slug && !found.has(role.department_id)) {
        found.set(role.department_id, {
          id: role.department_id,
          slug: role.department_slug,
          label: departmentLabel(role.department_slug),
        });
      }
    }
  }
  const order = Object.keys(DEPARTMENT_LABELS);
  return [...found.values()].sort(
    (a, b) => rank(order, a.slug) - rank(order, b.slug) || a.label.localeCompare(b.label),
  );
}

const rank = (order: string[], slug: string) => {
  const index = order.indexOf(slug);
  return index === -1 ? order.length : index;
};

export interface DepartmentSummary extends DepartmentRef {
  users: Array<{ id: string; name: string; email: string; role: RoleKey; active: boolean }>;
  /** Expedientes con al menos una membresía activa de alguien del departamento. */
  projectCodes: string[];
}

/** Usuarios (con rol activo) y expedientes por departamento. */
export function summarizeDepartments(users: readonly GovernanceUser[]): DepartmentSummary[] {
  return departmentsFromUsers(users).map((department) => {
    const members = users.flatMap((user) =>
      user.roles
        .filter((role) => role.department_id === department.id && role.is_active)
        .map((role) => ({
          id: user.id,
          name: user.display_name,
          email: user.email,
          role: role.role_key,
          active: user.status === "active",
        })),
    );
    const ids = new Set(members.map((member) => member.id));
    const codes = new Set<string>();
    for (const user of users) {
      if (!ids.has(user.id)) continue;
      for (const membership of user.memberships) {
        if (membership.status === "active" && membership.project_code) {
          codes.add(membership.project_code);
        }
      }
    }
    return { ...department, users: members, projectCodes: [...codes].sort() };
  });
}
