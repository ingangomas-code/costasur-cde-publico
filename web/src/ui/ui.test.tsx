import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api";
import { DataTable } from "./DataTable";
import { ErrorState } from "./ErrorState";
import { FormField } from "./FormField";
import { FormatIcon, formatOf } from "./FormatIcon";
import { Input } from "./Input";
import { Modal } from "./Modal";
import { ProgressBar } from "./ProgressBar";
import { ProgressRing } from "./ProgressRing";
import { StatusBadge } from "./StatusBadge";
import { Tabs } from "./Tabs";

describe("StatusBadge", () => {
  it("muestra el estado con texto e icono, nunca solo color", () => {
    render(<StatusBadge tone="danger" label="Paralizada" icon="block" />);
    const badge = screen.getByText("Paralizada").parentElement!;
    expect(badge).toHaveTextContent("block");
    expect(badge.className).toContain("text-danger");
  });
});

describe("ProgressBar", () => {
  it("se expone como progressbar con su etiqueta y acota el valor a 0–100", () => {
    render(<ProgressBar value="140" />);
    const bar = screen.getByRole("progressbar", { name: "Progreso" });
    expect(bar).toHaveAttribute("aria-valuenow", "100");
  });

  it("trata valores vacíos como 0", () => {
    render(<ProgressBar value={null} label="" />);
    expect(screen.getByRole("progressbar", { name: "Avance" })).toHaveAttribute(
      "aria-valuenow",
      "0",
    );
  });
});

describe("FormField", () => {
  it("asocia etiqueta, ayuda y error al control", () => {
    render(
      <FormField label="Título" hint="Visible para el propietario." error="Obligatorio" required>
        <Input />
      </FormField>,
    );
    const input = screen.getByLabelText(/Título/);
    expect(input).toBeRequired();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Obligatorio Visible para el propietario.");
  });
});

describe("Tabs", () => {
  it("cambia de pestaña con las flechas del teclado", async () => {
    const user = userEvent.setup();
    render(
      <Tabs
        label="Secciones"
        items={[
          { id: "a", label: "Documentos", content: <p>Panel A</p> },
          { id: "b", label: "Bitácora", content: <p>Panel B</p> },
        ]}
      />,
    );
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Panel A");
    await user.click(screen.getByRole("tab", { name: "Documentos" }));
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Bitácora" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Bitácora" })).toHaveFocus();
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Panel B");
  });
});

describe("Modal", () => {
  it("se anuncia como diálogo con título y cierra con el botón", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Autorizar contratista">
        Contenido
      </Modal>,
    );
    expect(screen.getByRole("dialog", { name: "Autorizar contratista" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cerrar" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("no renderiza contenido cerrado", () => {
    render(
      <Modal open={false} onClose={() => undefined} title="Oculto">
        Contenido
      </Modal>,
    );
    expect(screen.queryByText("Contenido")).not.toBeInTheDocument();
  });
});

describe("ErrorState", () => {
  it("distingue una ruta de la API aún no publicada", () => {
    render(<ErrorState error={new ApiError(404, "Not Found")} onRetry={() => undefined} />);
    expect(screen.getByRole("status")).toHaveTextContent("Servicio en preparación");
    expect(screen.queryByRole("button", { name: "Reintentar" })).not.toBeInTheDocument();
  });

  it("muestra el mensaje del servidor y permite reintentar", async () => {
    const onRetry = vi.fn();
    render(<ErrorState error={new ApiError(403, "No autorizado")} onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("No autorizado");
    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

describe("DataTable", () => {
  const columns = [{ key: "name", header: "Nombre", cell: (row: { id: string }) => row.id }];

  it("muestra el estado vacío", () => {
    render(<DataTable caption="Prueba" columns={columns} rows={[]} rowKey={(row) => row.id} />);
    expect(screen.getByText("Sin resultados")).toBeInTheDocument();
  });

  it("abre una fila con Enter", async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    render(
      <DataTable
        caption="Prueba"
        columns={columns}
        rows={[{ id: "CDE-1" }]}
        rowKey={(row) => row.id}
        onRowClick={onRowClick}
      />,
    );
    expect(screen.getByRole("table", { name: "Prueba" })).toBeInTheDocument();
    await user.tab();
    await user.keyboard("{Enter}");
    expect(onRowClick).toHaveBeenCalledWith({ id: "CDE-1" });
  });
});

describe("avisos al cambiar de persona", () => {
  it("los avisos de la sesión anterior desaparecen", async () => {
    const { ToastProvider } = await import("./Toast");
    const { useToast } = await import("./toast-context");
    function Shout() {
      const toast = useToast();
      return (
        <button type="button" onClick={() => toast.show({ title: "Aviso de la persona A" })}>
          Avisar
        </button>
      );
    }
    const { rerender } = render(
      <ToastProvider resetKey="a">
        <Shout />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Avisar" }));
    expect(screen.getByText("Aviso de la persona A")).toBeInTheDocument();
    rerender(
      <ToastProvider resetKey="b">
        <Shout />
      </ToastProvider>,
    );
    expect(screen.queryByText("Aviso de la persona A")).not.toBeInTheDocument();
  });
});

describe("FormatIcon", () => {
  it("reconoce el formato por extensión o por valor del espacio", () => {
    expect(formatOf("plano.PDF")).toBe("pdf");
    expect(formatOf("planta.dxf")).toBe("dwg");
    expect(formatOf("dwg")).toBe("dwg");
    expect(formatOf("foto.jpeg")).toBe("imagen");
    expect(formatOf("modelo.ifc")).toBe("ifc");
    expect(formatOf("memoria.docx")).toBeNull();
  });

  it("muestra el nombre del formato o, sin texto, lo da como nombre accesible", () => {
    const { rerender } = render(<FormatIcon format="dwg" />);
    expect(screen.getByText("DWG")).toBeInTheDocument();
    rerender(<FormatIcon format="ifc" showLabel={false} />);
    expect(screen.getByRole("img", { name: "IFC" })).toBeInTheDocument();
  });
});

describe("ProgressRing", () => {
  it("se expone como progressbar con su etiqueta y acota el valor", () => {
    render(<ProgressRing value="93" label="Planos técnicos: 13 de 14" />);
    expect(screen.getByRole("progressbar", { name: "Planos técnicos: 13 de 14" })).toHaveAttribute(
      "aria-valuenow",
      "93",
    );
  });
});
