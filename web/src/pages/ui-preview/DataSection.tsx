import { ProjectsTable } from "../../features/projects/ProjectsTable";
import { Card, Tabs } from "../../ui";
import { sampleProjects } from "./sample";
import { Section } from "./Section";

/** Pestañas y tabla de datos (con su estado de carga). */
export function DataSection() {
  return (
    <Section
      id="datos"
      title="Pestañas y tablas"
      description="Pestañas con flechas, Inicio y Fin. Filas de tabla navegables con Tab y activables con Enter; en móvil se ocultan columnas secundarias."
    >
      <Card>
        <Tabs
          label="Ejemplo de pestañas"
          items={[
            {
              id: "listado",
              label: "Expedientes",
              icon: "folder_open",
              count: sampleProjects.length,
              content: <ProjectsTable projects={sampleProjects} onOpen={() => undefined} />,
            },
            {
              id: "cargando",
              label: "Cargando",
              icon: "hourglass_empty",
              content: <ProjectsTable projects={undefined} loading />,
            },
            {
              id: "vacio",
              label: "Vacío",
              icon: "inbox",
              count: 0,
              content: <ProjectsTable projects={[]} />,
            },
          ]}
        />
      </Card>
    </Section>
  );
}
