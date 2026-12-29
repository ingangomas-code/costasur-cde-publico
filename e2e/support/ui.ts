import { expect, type Page } from "@playwright/test";

/**
 * Aviso (toast) más reciente con ese texto. Los avisos usan role="status" (o "alert" si son
 * errores) y sobreviven al cambio de persona, así que se toma siempre el último.
 */
export function toast(page: Page, text: string | RegExp) {
  return page.getByRole("status").or(page.getByRole("alert")).filter({ hasText: text }).last();
}

/** Pestañas del expediente bajo el visor (ADR 0021): Visor, Trámite, Agenda, Reportes, Historial. */
export function sectionTabs(page: Page) {
  return page.getByRole("main").getByRole("tablist", { name: "Secciones del expediente" });
}

/** Abre una pestaña del expediente (cada una carga la primera vez que se abre). */
export async function openSection(page: Page, name: RegExp) {
  const tab = sectionTabs(page).getByRole("tab", { name });
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}
