import type { RoleKey } from "../lib/roles";
import type { PageKey, PageProps } from "./pages";

/*
 * Mapa de rutas, destinos y navegación portado tal cual del MVP
 * (CDE-COSTASUR-MVP/src/App.tsx, RequireAuth.tsx, Sidebar.tsx, TopBar.tsx y Login.tsx).
 * Lo cambiará el autor más adelante: no se rediseña aquí.
 */

/** Clave de área tal como la usa el Layout del MVP (`<Layout role="…">`). */
export type AreaKey =
  | "gobernanza"
  | "propietario"
  | "arquitecto"
  | "contratista"
  | "revision-tecnica"
  | "control-obras"
  | "legal"
  | "electrica"
  | "hidrosanitaria"
  | "paisajismo"
  | "mensura"
  | "seguridad"
  | "admin";

export interface RouteEntry {
  /** Relativa a la base del área; "" es la portada (index). */
  path: string;
  page: PageKey;
  props?: PageProps;
}

export interface AreaConfig {
  key: AreaKey;
  base: string;
  /** Roles con acceso (RequireAuth del MVP: el Administrador General entra en todas salvo Gobernanza). */
  roles: RoleKey[];
  routes: RouteEntry[];
}

type Department = "legal" | "electrica" | "hidrosanitaria" | "paisajismo" | "mensura" | "seguridad";

function departmentArea(
  key: Department,
  role: RoleKey,
  reviewPath: "revision" | "validaciones",
  dashboard: PageProps,
  shortName: string,
): AreaConfig {
  return {
    key,
    base: `/${key}`,
    roles: [role, "admin_general"],
    routes: [
      { path: "", page: "dashboardAnalytics", props: { role: key } },
      { path: reviewPath, page: "departmentDashboard", props: { ...dashboard, deptKey: key } },
      {
        path: "proyectos",
        page: "departmentProyectos",
        props: { department: shortName, deptKey: key },
      },
      {
        path: "proyectos/:id",
        page: "departmentProjectDetails",
        props: { department: shortName, deptKey: key },
      },
      { path: "calendario", page: "calendar" },
    ],
  };
}

export const AREAS: AreaConfig[] = [
  {
    key: "gobernanza",
    base: "/gobernanza",
    roles: ["gobernanza"],
    routes: [
      { path: "", page: "governancePortal" },
      { path: "solicitudes", page: "governancePortal" },
      { path: "calendario", page: "calendar" },
    ],
  },
  {
    key: "propietario",
    base: "/propietario",
    roles: ["propietario"],
    routes: [
      { path: "", page: "ownerDashboard" },
      { path: "mis-propiedades", page: "ownerDashboard" },
      { path: "mis-propiedades/:id", page: "projectDetails" },
      { path: "mis-propiedades/:id/documentos/:documentId", page: "documentViewer" },
    ],
  },
  {
    key: "arquitecto",
    base: "/arquitecto",
    roles: ["arquitecto"],
    routes: [
      { path: "", page: "dashboardAnalytics", props: { role: "arquitecto" } },
      { path: "mis-proyectos", page: "architectPortal" },
    ],
  },
  {
    key: "contratista",
    base: "/contratista",
    roles: ["contratista"],
    routes: [
      { path: "", page: "dashboardAnalytics", props: { role: "contratista" } },
      { path: "obras-activas", page: "contractorPortal" },
    ],
  },
  {
    key: "revision-tecnica",
    base: "/revision-tecnica",
    roles: ["revision_tecnica", "admin_general"],
    routes: [
      { path: "", page: "dashboardAnalytics", props: { role: "revision-tecnica" } },
      { path: "revision", page: "technicalReview" },
      { path: "proyectos", page: "revisionTecnicaProyectos" },
      { path: "proyectos/:id", page: "revisionTecnicaProjectDetails" },
      { path: "calendario", page: "calendar" },
    ],
  },
  {
    key: "control-obras",
    base: "/control-obras",
    roles: ["control_obras", "admin_general"],
    routes: [
      { path: "", page: "dashboardAnalytics", props: { role: "control-obras" } },
      { path: "control", page: "controlDeObras" },
      { path: "proyectos", page: "controlDeObrasProyectos" },
      { path: "proyectos/:id", page: "controlDeObrasProjectDetails" },
      { path: "calendario", page: "calendar" },
    ],
  },
  departmentArea(
    "legal",
    "legal",
    "validaciones",
    {
      department: "Legal",
      icon: "gavel",
      type: "validaciones legales y verificación de propietarios",
    },
    "Legal",
  ),
  departmentArea(
    "electrica",
    "electrica",
    "revision",
    {
      department: "Ingeniería Eléctrica",
      icon: "electrical_services",
      type: "revisión de planos eléctricos",
    },
    "Eléctrica",
  ),
  departmentArea(
    "hidrosanitaria",
    "hidrosanitaria",
    "revision",
    {
      department: "Ing. Hidrosanitaria",
      icon: "plumbing",
      type: "revisión de planos hidrosanitarios",
    },
    "Hidrosanitaria",
  ),
  departmentArea(
    "paisajismo",
    "paisajismo",
    "revision",
    { department: "Paisajismo", icon: "park", type: "revisión de planos de jardinería" },
    "Paisajismo",
  ),
  departmentArea(
    "mensura",
    "mensura",
    "revision",
    { department: "Mensura", icon: "straighten", type: "revisión topográfica y deslindes" },
    "Mensura",
  ),
  departmentArea(
    "seguridad",
    "seguridad",
    "revision",
    {
      department: "Seguridad y Guardianes",
      icon: "security",
      type: "control de accesos y seguridad de obra",
    },
    "Seguridad",
  ),
  {
    key: "admin",
    base: "/admin",
    roles: ["admin_general"],
    routes: [
      { path: "", page: "adminSupervision" },
      { path: "mapa", page: "adminMapaGeneral" },
      { path: "dashboard", page: "dashboardAnalytics", props: { role: "admin" } },
      { path: "proyectos", page: "adminProyectos" },
      { path: "departamentos", page: "adminDepartamentos" },
      { path: "proyectos/:id", page: "adminProjectSupervision" },
      { path: "proyectos/:id/documentos", page: "controlDeObrasProjectDetails" },
      { path: "calendario", page: "calendar" },
    ],
  },
];

/** Destino tras entrar, por rol principal (Login.tsx del MVP). */
export const DESTINATIONS: Record<RoleKey, string> = {
  admin_general: "/admin",
  gobernanza: "/gobernanza",
  propietario: "/propietario/mis-propiedades",
  arquitecto: "/arquitecto/mis-proyectos",
  contratista: "/contratista/obras-activas",
  revision_tecnica: "/revision-tecnica",
  control_obras: "/control-obras",
  legal: "/legal",
  electrica: "/electrica",
  hidrosanitaria: "/hidrosanitaria",
  paisajismo: "/paisajismo",
  mensura: "/mensura",
  seguridad: "/seguridad",
};

export function homePath(role: RoleKey | null): string {
  return role ? DESTINATIONS[role] : "/propietario/mis-propiedades";
}

export function joinPath(base: string, path: string): string {
  return path ? `${base}/${path}` : base;
}

/** Área cuya base contiene la ruta. */
export function areaForPath(pathname: string): AreaConfig | null {
  return (
    AREAS.find((area) => pathname === area.base || pathname.startsWith(`${area.base}/`)) ?? null
  );
}

/** Perfiles del selector de demostración, en el orden y con los textos del MVP. */
export const DEMO_PROFILES: Array<{ value: string; label: string; role: RoleKey }> = [
  { value: "propietario", label: "Propietario", role: "propietario" },
  { value: "legal", label: "Departamento Legal", role: "legal" },
  { value: "arquitectura", label: "Departamento de Arquitectura", role: "revision_tecnica" },
  { value: "arquitecto", label: "Arquitecto", role: "arquitecto" },
  { value: "contratista", label: "Contratista", role: "contratista" },
  { value: "obras", label: "Control de Obras", role: "control_obras" },
  { value: "electrica", label: "Electricidad", role: "electrica" },
  { value: "hidrosanitaria", label: "Hidrosanitaria", role: "hidrosanitaria" },
  { value: "paisajismo", label: "Paisajismo", role: "paisajismo" },
  { value: "mensura", label: "Mensura", role: "mensura" },
  { value: "seguridad", label: "Seguridad", role: "seguridad" },
  { value: "admin", label: "Administración General", role: "admin_general" },
  { value: "gobernanza", label: "Gobernanza", role: "gobernanza" },
];
