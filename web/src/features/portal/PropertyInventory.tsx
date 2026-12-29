import { useState } from "react";
import { DataTable, FormField, Input, type Column } from "../../ui";
import { ProjectStatusBadge } from "../projects/ProjectStatusBadge";
import { useProperties, type PropertyWithProjects } from "../properties/api";
import { PROPERTY_TYPE_LABELS } from "../properties/labels";
import { SectionTitle } from "./PageLayout";

const columns: Column<PropertyWithProjects>[] = [
  {
    key: "name",
    header: "Propiedad",
    cell: (property) => (
      <div className="min-w-44">
        <p className="font-medium text-ink">{property.name}</p>
        <p className="text-caption text-muted">{property.property_code}</p>
      </div>
    ),
  },
  {
    key: "type",
    header: "Tipo",
    hideOnMobile: true,
    cell: (property) => PROPERTY_TYPE_LABELS[property.property_type],
  },
  {
    key: "sector",
    header: "Sector",
    hideOnMobile: true,
    cell: (property) => property.sector ?? "—",
  },
  {
    key: "active",
    header: "Activo",
    cell: (property) => {
      const project = property.projects[0];
      return project ? (
        <ProjectStatusBadge status={project.operational_status} size="sm" />
      ) : (
        <span className="text-muted">Sin expediente activo</span>
      );
    },
  },
];

/**
 * Inventario de propiedades (SupervisorPropertyInventory del MVP) con datos reales de
 * GET /api/properties: el activo es la entidad permanente.
 */
export function PropertyInventory({ contextLabel }: { contextLabel: string }) {
  const properties = useProperties();
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const rows = properties.data?.filter(
    (property) =>
      !term ||
      `${property.name} ${property.property_code} ${property.sector ?? ""}`
        .toLowerCase()
        .includes(term),
  );

  return (
    <section className="rounded-panel border border-line bg-surface p-6">
      <SectionTitle
        eyebrow={contextLabel}
        title="Inventario de propiedades"
        aside={
          properties.data && (
            <span className="rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent-strong">
              {properties.data.length} propiedades
            </span>
          )
        }
      />
      <FormField label="Buscar propiedad" className="mt-5 max-w-sm">
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Nombre, código o sector"
        />
      </FormField>
      <DataTable
        className="mt-4"
        caption="Inventario de propiedades"
        columns={columns}
        rows={rows}
        rowKey={(property) => property.id}
        loading={properties.isLoading}
        error={properties.error}
        onRetry={() => void properties.refetch()}
        emptyTitle="No hay propiedades con esos criterios."
      />
    </section>
  );
}
