// Accesibilidad del sistema de componentes con axe-core (WCAG 2.1 AA + buenas prácticas).
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { ApiError } from "../lib/api";
import { axeViolations } from "../test/axe";
import {
  Button,
  Card,
  CardHeader,
  DataTable,
  EmptyState,
  ErrorState,
  FormField,
  Icon,
  IconButton,
  Input,
  Modal,
  PageHeader,
  ProgressBar,
  Select,
  Skeleton,
  SkeletonText,
  Spinner,
  StatCard,
  StatusBadge,
  Tabs,
  Textarea,
  ToastProvider,
} from "./index";

interface Row {
  id: string;
  code: string;
  phase: string;
}

const rows: Row[] = [
  { id: "1", code: "CDE-DEMO-001", phase: "Obra activa" },
  { id: "2", code: "CDE-DEMO-002", phase: "Planos técnicos" },
];

const columns = [
  { key: "code", header: "Código", cell: (row: Row) => row.code },
  { key: "phase", header: "Fase", cell: (row: Row) => row.phase },
];

function Gallery() {
  return (
    <ToastProvider>
      <PageHeader
        title="Expedientes"
        eyebrow="Control de Obras"
        description="Bandeja del departamento"
        breadcrumbs={[{ label: "Inicio", to: "/" }, { label: "Expedientes" }]}
        actions={<Button icon="add">Nuevo</Button>}
      />
      <Card>
        <CardHeader
          title="Resumen"
          description="Inspecciones pendientes"
          actions={<Button>Ver</Button>}
        />
        <StatCard label="Obras activas" value={3} icon="construction" hint="Esta semana" />
        <StatCard label="Inspecciones" value={0} icon="fact_check" loading />
        <ProgressBar value={42} />
        <StatusBadge tone="success" label="Aprobado" icon="check_circle" />
        <StatusBadge tone="warning" label="Pendiente" />
      </Card>
      <Button variant="secondary">Secundario</Button>
      <Button variant="ghost" icon="download">
        Descargar
      </Button>
      <Button variant="danger" loading>
        Rechazar
      </Button>
      <Button variant="dark" disabled>
        Deshabilitado
      </Button>
      <IconButton icon="close" label="Cerrar" />
      <IconButton icon="notifications" label="Notificaciones" tone="onDark" filled />
      <Icon name="info" />
      <Spinner />
      <Skeleton />
      <SkeletonText lines={2} />
      <FormField label="Título" hint="Visible para el propietario" required>
        <Input />
      </FormField>
      <FormField label="Categoría" error="Obligatorio">
        <Select
          placeholder="Elige una categoría"
          options={[
            { value: "a", label: "Arquitectónico" },
            { value: "b", label: "Estructural", disabled: true },
          ]}
        />
      </FormField>
      <FormField label="Comentario">
        <Textarea />
      </FormField>
      <Tabs
        label="Secciones del expediente"
        items={[
          { id: "docs", label: "Documentos", icon: "description", count: 4, content: <p>A</p> },
          { id: "bitacora", label: "Bitácora", content: <p>B</p> },
        ]}
      />
      <DataTable
        caption="Expedientes del departamento"
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        onRowClick={() => undefined}
      />
      <DataTable caption="Vacía" columns={columns} rows={[]} rowKey={(row) => row.id} />
      <DataTable caption="Cargando" columns={columns} rows={undefined} loading rowKey={() => ""} />
      <EmptyState title="Sin documentos" description="Sube el primero" icon="folder_off" />
      <ErrorState error={new ApiError(500, "Error interno")} onRetry={() => undefined} />
      <ErrorState error={new ApiError(404, "Not Found")} compact />
    </ToastProvider>
  );
}

describe("axe · componentes de web/src/ui", () => {
  it("la galería de componentes no tiene infracciones", async () => {
    const { container } = render(
      <MemoryRouter>
        <Gallery />
      </MemoryRouter>,
    );
    expect(await axeViolations(container)).toEqual([]);
  });

  it("el modal abierto es un diálogo con nombre y descripción, sin infracciones", async () => {
    render(
      <Modal
        open
        onClose={() => undefined}
        title="Rechazar solicitud"
        description="Indica el motivo"
        footer={<Button>Confirmar</Button>}
      >
        <FormField label="Motivo">
          <Textarea />
        </FormField>
      </Modal>,
    );
    const dialog = screen.getByRole("dialog", { name: "Rechazar solicitud" });
    expect(dialog).toHaveAccessibleDescription("Indica el motivo");
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
