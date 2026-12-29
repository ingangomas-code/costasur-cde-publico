import type { Property } from "@cde/shared";
import type { ProjectDetail, ProjectMember } from "../projects/api";

/*
 * GET /api/projects/:id responde { project: { ...expediente, property, members, summary } }
 * (anidado), mientras que el tipo compartido ProjectDetail espera property y members en la raíz.
 * Hasta que se alinee el hook compartido, los portales leen ambos formatos.
 */

type NestedProject = ProjectDetail["project"] & {
  property?: Partial<Property> | null;
  members?: ProjectMember[];
};

export function detailMembers(detail: ProjectDetail): ProjectMember[] {
  return detail.members ?? (detail.project as NestedProject).members ?? [];
}

export function detailProperty(detail: ProjectDetail): Partial<Property> | null {
  return detail.property ?? (detail.project as NestedProject).property ?? null;
}

/** Detalle con property y members en la raíz, como lo espera el tipo compartido. */
export function normalizeDetail(detail: ProjectDetail): ProjectDetail {
  return {
    ...detail,
    property: detailProperty(detail) as Property,
    members: detailMembers(detail),
  };
}
