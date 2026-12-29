import type { AreaKey } from "./areas";

/*
 * Navegación portada del MVP sin cambios: entradas del Sidebar (texto, icono y orden),
 * botón de acción por rol y títulos de la TopBar.
 */

export interface SidebarLink {
  to: string;
  icon: string;
  label: string;
}

function department(
  key: string,
  icon: string,
  label: string,
  reviewPath = "revision",
): SidebarLink[] {
  return [
    { to: `/${key}/${reviewPath}`, icon, label },
    { to: `/${key}/proyectos`, icon: "folder_open", label: "Proyectos" },
    { to: `/${key}`, icon: "dashboard", label: "Dashboard" },
    { to: `/${key}/calendario`, icon: "calendar_month", label: "Calendario" },
  ];
}

export const SIDEBAR_LINKS: Record<AreaKey, SidebarLink[]> = {
  gobernanza: [
    { to: "/gobernanza", icon: "admin_panel_settings", label: "Gobernanza" },
    { to: "/gobernanza/solicitudes", icon: "approval", label: "Solicitudes" },
    { to: "/gobernanza/calendario", icon: "calendar_month", label: "Calendario" },
  ],
  propietario: [{ to: "/propietario/mis-propiedades", icon: "domain", label: "Mis Propiedades" }],
  arquitecto: [
    { to: "/arquitecto/mis-proyectos", icon: "architecture", label: "Mis Proyectos" },
    { to: "/arquitecto", icon: "dashboard", label: "Dashboard" },
  ],
  contratista: [
    { to: "/contratista/obras-activas", icon: "construction", label: "Mis Proyectos" },
    { to: "/contratista", icon: "dashboard", label: "Dashboard" },
  ],
  "revision-tecnica": [
    { to: "/revision-tecnica/revision", icon: "fact_check", label: "Revisión General" },
    { to: "/revision-tecnica/proyectos", icon: "folder_open", label: "Proyectos" },
    { to: "/revision-tecnica", icon: "dashboard", label: "Dashboard" },
    { to: "/revision-tecnica/calendario", icon: "calendar_month", label: "Calendario" },
  ],
  "control-obras": [
    { to: "/control-obras/control", icon: "construction", label: "Control de Obras General" },
    { to: "/control-obras/proyectos", icon: "folder_open", label: "Proyectos" },
    { to: "/control-obras", icon: "dashboard", label: "Dashboard" },
    { to: "/control-obras/calendario", icon: "calendar_month", label: "Calendario" },
  ],
  legal: department("legal", "gavel", "Validaciones Legales", "validaciones"),
  electrica: department("electrica", "electrical_services", "Revisión Eléctrica"),
  hidrosanitaria: department("hidrosanitaria", "plumbing", "Revisión Hidrosanitaria"),
  paisajismo: department("paisajismo", "park", "Revisión Paisajismo"),
  mensura: department("mensura", "straighten", "Revisión Mensura"),
  seguridad: department("seguridad", "security", "Revisión Seguridad"),
  admin: [
    { to: "/admin/mapa", icon: "admin_panel_settings", label: "Admin General" },
    { to: "/admin/proyectos", icon: "folder_open", label: "Proyectos Generales" },
    { to: "/admin/departamentos", icon: "corporate_fare", label: "Control Departamentos" },
    { to: "/admin/dashboard", icon: "dashboard", label: "Dashboard General" },
    { to: "/admin/calendario", icon: "calendar_month", label: "Calendario" },
  ],
};

/** Botón principal del Sidebar (solo propietario, arquitecto y contratista, como en el MVP). */
export const SIDEBAR_ACTION: Partial<Record<AreaKey, { label: string; to?: string }>> = {
  propietario: { label: "Nuevo Proyecto", to: "/propietario/mis-propiedades?nuevo=1" },
  arquitecto: { label: "Nuevo Proyecto" },
  contratista: { label: "Nuevo proyecto", to: "/contratista/obras-activas?nuevo=1" },
};

/** Título y rol mostrado en la TopBar (getRoleInfo del MVP). */
export const TOPBAR_INFO: Partial<Record<AreaKey, { title: string; displayRole: string }>> = {
  propietario: { title: "Portal Propietario", displayRole: "Propietario" },
  arquitecto: { title: "Portal Arquitecto", displayRole: "Arquitecto" },
  contratista: { title: "Portal Contratista", displayRole: "Contratista" },
  "revision-tecnica": { title: "Revisión Técnica", displayRole: "Depto. Arquitectura" },
  "control-obras": { title: "Control de Obras", displayRole: "Inspector (Control)" },
  legal: { title: "Depto. Legal", displayRole: "Revisor Legal" },
  electrica: { title: "Ing. Eléctrica", displayRole: "Ing. Eléctrico" },
  hidrosanitaria: { title: "Ing. Hidrosanitaria", displayRole: "Ing. Hidrosanitario" },
  paisajismo: { title: "Paisajismo", displayRole: "Paisajista" },
  admin: { title: "Administración", displayRole: "Administrador General" },
  gobernanza: { title: "Gobernanza", displayRole: "Gobernanza del CDE" },
  mensura: { title: "Mensura", displayRole: "Agrimensor" },
  seguridad: { title: "Seguridad", displayRole: "Inspector de Seguridad" },
};

/** Oficina que se muestra bajo el logotipo del Sidebar (antes fija: «Oficina de Control de Obras»). */
export const SIDEBAR_OFFICE: Record<AreaKey, string> = {
  gobernanza: "Gobernanza del CDE",
  propietario: "Portal de Propietarios",
  arquitecto: "Portal de Arquitectos",
  contratista: "Portal de Contratistas",
  "revision-tecnica": "Departamento de Arquitectura",
  "control-obras": "Oficina de Control de Obras",
  legal: "Departamento Legal",
  electrica: "Ingeniería Eléctrica",
  hidrosanitaria: "Ingeniería Hidrosanitaria",
  paisajismo: "Departamento de Paisajismo",
  mensura: "Departamento de Mensura",
  seguridad: "Seguridad de Obras",
  admin: "Administración General",
};

export const TOPBAR_DEFAULT = { title: "Costasur CDE", displayRole: "Usuario" };
