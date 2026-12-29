import { ROLE_KEYS, type RoleKey } from "@cde/shared";

export { ROLE_KEYS, type RoleKey };

interface RoleInfo {
  label: string;
  icon: string; // Material Symbols
}

export const ROLES: Record<RoleKey, RoleInfo> = {
  admin_general: { label: "Administración General", icon: "admin_panel_settings" },
  gobernanza: { label: "Gobernanza", icon: "account_balance" },
  propietario: { label: "Propietario", icon: "home_work" },
  arquitecto: { label: "Arquitecto / Tramitador", icon: "architecture" },
  contratista: { label: "Contratista", icon: "engineering" },
  revision_tecnica: { label: "Revisión Técnica", icon: "fact_check" },
  control_obras: { label: "Control de Obras", icon: "construction" },
  legal: { label: "Legal", icon: "gavel" },
  electrica: { label: "Electricidad", icon: "electrical_services" },
  hidrosanitaria: { label: "Hidrosanitaria", icon: "plumbing" },
  paisajismo: { label: "Paisajismo", icon: "park" },
  mensura: { label: "Mensura", icon: "straighten" },
  seguridad: { label: "Seguridad", icon: "security" },
};

// Si una persona tiene varios roles, este orden decide su portal principal.
const PRIORITY: RoleKey[] = [
  "gobernanza",
  "admin_general",
  "control_obras",
  "revision_tecnica",
  "arquitecto",
  "contratista",
  "propietario",
  "legal",
  "electrica",
  "hidrosanitaria",
  "paisajismo",
  "mensura",
  "seguridad",
];

export function isRoleKey(value: string): value is RoleKey {
  return (ROLE_KEYS as readonly string[]).includes(value);
}

export function primaryRole(roles: string[]): RoleKey | null {
  return PRIORITY.find((role) => roles.includes(role)) ?? null;
}

/** Roles ordenados por prioridad (para el selector de áreas de una persona con varios roles). */
export function sortRoles(roles: string[]): RoleKey[] {
  return PRIORITY.filter((role) => roles.includes(role));
}
