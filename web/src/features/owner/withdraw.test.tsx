import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { ConfirmButton } from "../../ui";
import { canWithdraw, WithdrawProjectCard } from "./WithdrawProjectCard";

describe("acciones que no se deshacen piden confirmación", () => {
  it("cancelar no hace nada; confirmar ejecuta y cierra", async () => {
    const onConfirm = vi.fn(async () => undefined);
    renderWithProviders(
      <ConfirmButton
        title="¿Registrar el pago?"
        description="Quedará saldada."
        confirmLabel="Sí"
        onConfirm={onConfirm}
      >
        Registrar pago
      </ConfirmButton>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Registrar pago" }));
    const dialog = screen.getByRole("dialog", { name: "¿Registrar el pago?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    expect(onConfirm).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Registrar pago" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Sí" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});

describe("desistir del trámite (propietario)", () => {
  it("solo antes del inicio de obra", () => {
    expect(canWithdraw("anteproyecto")).toBe(true);
    expect(canWithdraw("planos_tecnicos")).toBe(true);
    expect(canWithdraw("inicio_obra")).toBe(false);
    expect(canWithdraw("obra_activa")).toBe(false);
  });

  it("exige un motivo y lo envía", async () => {
    const fetchMock = mockApi({ "/api/projects/p-1/desistir": { ok: true } });
    const { container } = renderWithProviders(
      <WithdrawProjectCard projectId="p-1" code="DEMO-LOTE-006-2026-0009" />,
      { session: fakeSession(["propietario"]) },
    );
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Desistir del trámite" }));
    const dialog = screen.getByRole("dialog", {
      name: /Desistir del trámite DEMO-LOTE-006-2026-0009/,
    });
    const confirm = within(dialog).getByRole("button", { name: "Desistir" });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText("Motivo"), "Lo abrí por error");
    await userEvent.click(confirm);
    const call = (fetchMock.mock.calls as unknown as [string, RequestInit][]).find(([url]) =>
      String(url).includes("/desistir"),
    );
    expect(call).toBeTruthy();
    expect(JSON.parse(String(call![1].body))).toEqual({ reason: "Lo abrí por error" });
  });
});
