import { expect, type Page } from "@playwright/test";
import { openSection, sectionTabs, toast } from "./ui";

type Decision = "Aprobar" | "Favorable" | "Devolver" | "Rechazar" | "Comentar";

const TOAST_LABEL: Record<Decision, string> = {
  Aprobar: "Aprobado",
  // Dictamen de un departamento de disciplina (0083: el sello lo pone Arquitectura).
  Favorable: "Favorable",
  Devolver: "Devuelto",
  Rechazar: "Rechazado",
  Comentar: "Comentado",
};

/**
 * Registra un dictamen en el formulario «Decisión de revisión» del documento seleccionado
 * en el visor de la ficha (Revisión Técnica o un departamento).
 */
export async function registerDecision(page: Page, decision: Decision, comment?: string) {
  // El contador de «Dictámenes registrados» es la prueba de que la BD lo guardó: el aviso
  // (toast) de un dictamen anterior puede seguir en pantalla tras cambiar de persona. Con el
  // visor (ADR 0021) está en la pestaña «Historial»; el dictamen se da en el visor.
  const tabs = (await sectionTabs(page).count()) > 0;
  const counter = page.getByText(/^\d+ dictámenes$/);
  if (tabs) await openSection(page, /Historial/);
  await expect(counter).toBeVisible();
  const before = Number.parseInt((await counter.textContent()) ?? "", 10);
  if (tabs) await openSection(page, /Visor de Planos/);
  await attemptDecision(page, decision, comment);
  await expect(toast(page, `Dictamen registrado: ${TOAST_LABEL[decision]}`)).toBeVisible();
  if (tabs) await openSection(page, /Historial/);
  await expect(counter).toHaveText(`${before + 1} dictámenes`);
  if (tabs) await openSection(page, /Visor de Planos/);
}

/** Envía el dictamen sin suponer el resultado (para comprobar que un gate lo rechaza). */
export async function attemptDecision(page: Page, decision: Decision, comment?: string) {
  const form = page.getByRole("form", { name: "Decisión de revisión" });
  await form.getByRole("radio", { name: decision }).check();
  if (comment) await form.getByRole("textbox", { name: "Comentario" }).fill(comment);
  await form.getByRole("button", { name: "Registrar dictamen" }).click();
}

/** Selecciona un documento en la lista lateral «Planos y vistas» de la ficha de revisión. */
export async function selectReviewDocument(page: Page, title: string | RegExp) {
  const button = page.getByRole("button", { name: title }).first();
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

/** Fase actual del recorrido «Fases del expediente» (PhaseStepper, aria-current="step"). */
export async function expectPhase(page: Page, label: string) {
  const current = page
    .getByRole("list", { name: "Fases del expediente" })
    .locator('[aria-current="step"]');
  await expect(current).toContainText(label);
}
