import { AREAS, joinPath } from "../../app/areas";
import { PAGES, type PageStatus } from "../../app/pages";
import { isRoleKey, ROLES } from "../../lib/roles";
import { DataTable, StatusBadge, type Column } from "../../ui";
import { Section } from "./Section";

interface RouteRow {
  path: string;
  component: string;
  status: PageStatus;
  roles: string;
}

const ROWS: RouteRow[] = [
  { path: "/", component: "Login", status: "portado", roles: "Sin sesión" },
  ...AREAS.flatMap((area) =>
    area.routes.map((entry) => ({
      path: joinPath(area.base, entry.path),
      component: PAGES[entry.page].mvp,
      status: PAGES[entry.page].status,
      roles: area.roles.map((role) => (isRoleKey(role) ? ROLES[role].label : role)).join(", "),
    })),
  ),
];

const columns: Column<RouteRow>[] = [
  {
    key: "path",
    header: "Ruta",
    cell: (row) => <code className="text-small whitespace-nowrap text-ink">{row.path}</code>,
  },
  { key: "component", header: "Componente (MVP)", cell: (row) => row.component },
  {
    key: "status",
    header: "Estado",
    cell: (row) =>
      row.status === "portado" ? (
        <StatusBadge size="sm" tone="success" label="Portado" />
      ) : (
        <StatusBadge size="sm" tone="neutral" icon="construction" label="Esqueleto" />
      ),
  },
  {
    key: "roles",
    header: "Acceso",
    hideOnMobile: true,
    cell: (row) => <span className="text-muted">{row.roles}</span>,
  },
];

/** Tabla «ruta → componente → estado» del mapa de rutas conservado del MVP. */
export function RoutesSection() {
  const ported = ROWS.filter((row) => row.status === "portado").length;
  return (
    <Section
      id="rutas"
      title="Rutas conservadas del MVP"
      description={
        <>
          Mapa de rutas idéntico a <code>CDE-COSTASUR-MVP/src/App.tsx</code> ({ROWS.length} rutas).{" "}
          <b>Portado</b>: estructura del MVP con datos reales que la API ya sirve ({ported}).{" "}
          <b>Esqueleto</b>: mismos títulos, botones y distribución; sus paneles se completan en la
          Ola 2 o al publicarse el endpoint que ya consumen.
        </>
      }
    >
      <div className="rounded-panel border border-line bg-surface">
        <DataTable
          caption="Rutas del CDE"
          columns={columns}
          rows={ROWS}
          rowKey={(row) => row.path}
        />
      </div>
    </Section>
  );
}
