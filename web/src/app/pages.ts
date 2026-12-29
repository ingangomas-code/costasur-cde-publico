import { lazy, type ComponentType, type LazyExoticComponent } from "react";

/** Props que el App.tsx del MVP pasaba a algunas pantallas (rol del dashboard, departamento…). */
export interface PageProps {
  role?: string;
  department?: string;
  icon?: string;
  type?: string;
  deptKey?: string;
}

/**
 * portado: estructura del MVP con datos reales que la API ya sirve.
 * esqueleto: estructura, títulos y botones del MVP; el contenido llega en la Ola 2 (o cuando
 * B/C publiquen el endpoint, que la pantalla ya consume).
 */
export type PageStatus = "portado" | "esqueleto";

interface PageInfo {
  component: LazyExoticComponent<ComponentType<PageProps>>;
  /** Componente equivalente en CDE-COSTASUR-MVP/src/pages. */
  mvp: string;
  status: PageStatus;
}

const page = (
  loader: () => Promise<{ default: ComponentType<PageProps> }>,
  mvp: string,
  status: PageStatus,
): PageInfo => ({
  component: lazy(loader),
  mvp,
  status,
});

export const PAGES = {
  governancePortal: page(
    () => import("../pages/mvp/GovernancePortal"),
    "GovernancePortal",
    "portado",
  ),
  calendar: page(() => import("../pages/mvp/CalendarPage"), "CalendarPage", "portado"),
  // R1.5: biblioteca de normativa (pantalla nueva, no existía en el MVP).
  normativa: page(() => import("../pages/mvp/NormativaPage"), "—", "portado"),
  ownerDashboard: page(() => import("../pages/mvp/OwnerDashboard"), "OwnerDashboard", "portado"),
  projectDetails: page(() => import("../pages/mvp/ProjectDetails"), "ProjectDetails", "portado"),
  documentViewer: page(
    () => import("../pages/mvp/DocumentViewerPage"),
    "DocumentViewerPage",
    "portado",
  ),
  dashboardAnalytics: page(
    () => import("../pages/mvp/DashboardAnalytics"),
    "DashboardAnalytics",
    "portado",
  ),
  architectPortal: page(() => import("../pages/mvp/ArchitectPortal"), "ArchitectPortal", "portado"),
  contractorPortal: page(
    () => import("../pages/mvp/ContractorPortal"),
    "ContractorPortal",
    "portado",
  ),
  technicalReview: page(() => import("../pages/mvp/TechnicalReview"), "TechnicalReview", "portado"),
  revisionTecnicaProyectos: page(
    () => import("../pages/mvp/RevisionTecnicaProyectos"),
    "RevisionTecnicaProyectos",
    "portado",
  ),
  revisionTecnicaProjectDetails: page(
    () => import("../pages/mvp/RevisionTecnicaProjectDetails"),
    "RevisionTecnicaProjectDetails",
    "portado",
  ),
  controlDeObras: page(() => import("../pages/mvp/ControlDeObras"), "ControlDeObras", "portado"),
  controlDeObrasProyectos: page(
    () => import("../pages/mvp/ControlDeObrasProyectos"),
    "ControlDeObrasProyectos",
    "portado",
  ),
  controlDeObrasProjectDetails: page(
    () => import("../pages/mvp/ControlDeObrasProjectDetails"),
    "ControlDeObrasProjectDetails",
    "portado",
  ),
  departmentDashboard: page(
    () => import("../pages/mvp/DepartmentDashboard"),
    "DepartmentDashboard",
    "portado",
  ),
  departmentProyectos: page(
    () => import("../pages/mvp/DepartmentProyectos"),
    "DepartmentProyectos",
    "portado",
  ),
  departmentProjectDetails: page(
    () => import("../pages/mvp/DepartmentProjectDetails"),
    "DepartmentProjectDetails",
    "portado",
  ),
  adminMapaGeneral: page(
    () => import("../pages/mvp/AdminMapaGeneral"),
    "AdminMapaGeneral",
    "portado",
  ),
  // Portada de Administración General: trabajo de los departamentos (no datos de propietarios).
  adminSupervision: page(() => import("../pages/mvp/AdminSupervision"), "—", "portado"),
  adminProjectSupervision: page(
    () => import("../pages/mvp/AdminProjectSupervision"),
    "—",
    "portado",
  ),
  adminProyectos: page(() => import("../pages/mvp/AdminProyectos"), "AdminProyectos", "portado"),
  adminDepartamentos: page(
    () => import("../pages/mvp/AdminDepartamentos"),
    "AdminDepartamentos",
    "portado",
  ),
} satisfies Record<string, PageInfo>;

export type PageKey = keyof typeof PAGES;
