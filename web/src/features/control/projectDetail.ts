import type { Project, Property } from "@cde/shared";
import type { ProjectDetail, ProjectMember } from "../projects/api";

/** Miembro tal como lo devuelve GET /api/projects/:id (con el departamento resuelto). */
export interface DetailMember extends ProjectMember {
  department_slug?: string | null;
  department_name?: string | null;
}

type NestedProject = Project & {
  property?: Pick<Property, "id" | "name" | "property_code"> | null;
  members?: DetailMember[];
  summary?: Record<string, number>;
};

/**
 * Normaliza la ficha del expediente. El hook compartido tipa `{ project, property, members }`,
 * pero la API de la Ola 1 anida `property`, `members` y `summary` dentro de `project`; se aceptan
 * ambas formas para que las pantallas funcionen hoy y cuando se alinee el tipo.
 */
export function detailParts(detail: ProjectDetail) {
  const nested = detail.project as NestedProject;
  return {
    project: detail.project,
    property: detail.property ?? nested.property ?? null,
    members: (detail.members as DetailMember[] | undefined) ?? nested.members ?? [],
    summary: detail.counts ?? nested.summary ?? {},
  };
}

/** Miembros activos con los que se puede asignar una incidencia o una inspección. */
export function activeMembers(members: DetailMember[]): DetailMember[] {
  return members.filter((member) => member.status === "active");
}
