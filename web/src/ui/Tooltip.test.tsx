import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { IconButton } from "./IconButton";
import { TooltipLayer } from "./Tooltip";

describe("nombre de los botones de solo icono", () => {
  it("aparece al pasar el puntero y se va al salir", async () => {
    const user = userEvent.setup();
    render(
      <>
        <IconButton icon="download" label="Descargar" />
        <p>fuera</p>
        <TooltipLayer />
      </>,
    );
    const button = screen.getByRole("button", { name: "Descargar" });
    expect(button).not.toHaveAttribute("title");
    await user.hover(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Descargar");
    await user.hover(screen.getByText("fuera"));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});
