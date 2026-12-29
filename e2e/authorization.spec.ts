import { devices, expect, test } from "@playwright/test";
import { actAs, loginFromEntry } from "./support/personas";
import { toast } from "./support/ui";

/*
 * ADR 0018 (0085): abrir el proyecto desde el perfil del propietario ya es la autorización.
 * Desde el móvil, en tres pasos (iniciar, completar, abrir), sin carta ni confirmación aparte:
 * el CDE genera la autorización pendiente y el arquitecto acepta el encargo, con lo que queda
 * vigente y el expediente pasa a anteproyecto.
 */
test.use({ ...devices["Pixel 7"] });

/** El expediente se llama como el activo: el propietario no escribe otro nombre. */
const TITLE = "Villa Dye Fore #55 (demo)";

/** Autorización del expediente: `current` es la vigente y `pending` la que espera al profesional. */
async function authorizationOf(page: import("@playwright/test").Page, projectId: string) {
  const response = await page.request.get(`/api/projects/${projectId}/autorizacion`);
  expect(response.ok()).toBe(true);
  return (await response.json()) as {
    current: { evidence_type: string; status: string } | null;
    pending: { evidence_type: string; status: string } | null;
  };
}

test("el propietario abre el proyecto desde el móvil y eso autoriza a su arquitecto", async ({
  page,
}) => {
  await loginFromEntry(page, "propietario");

  // Paso 1: iniciar el proyecto en su villa libre (DEMO-VILLA-005).
  const villa = page.getByRole("article").filter({ hasText: "DEMO-VILLA-005" });
  await villa.getByRole("button", { name: "Iniciar proyecto en esta propiedad" }).click();

  // Paso 2: completar el tipo de obra y el correo del arquitecto.
  const modal = page.getByRole("dialog", { name: "Iniciar proyecto en mi propiedad" });
  await expect(modal.getByRole("combobox", { name: "Propiedad" })).toContainText("DEMO-VILLA-005");
  await modal.getByRole("combobox", { name: "Tipo de obra" }).selectOption("remodelacion");
  await modal
    .getByLabel("Correo del arquitecto o del contratista")
    .fill("architect.demo@costasur.com");

  // Paso 3: abrir el expediente.
  await modal.getByRole("button", { name: "Abrir expediente" }).click();
  await expect(toast(page, "Expediente abierto")).toBeVisible();
  await expect(page).toHaveURL(/\/propietario\/mis-propiedades\/[0-9a-f-]{36}$/);
  const projectId = new URL(page.url()).pathname.split("/").at(-1)!;
  await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();

  // La autorización nace con el expediente, pendiente de que el arquitecto acepte.
  const opened = await authorizationOf(page, projectId);
  expect(opened.current).toBeNull();
  expect(opened.pending).toMatchObject({ evidence_type: "cde", status: "pendiente" });

  // El arquitecto acepta el encargo desde su portal.
  await actAs(page, "arquitecto");
  const pending = page.getByRole("region", { name: "Encargos por aceptar" });
  await pending
    .getByRole("listitem")
    .filter({ hasText: TITLE })
    .getByRole("button", { name: "Aceptar el encargo" })
    .click();
  await expect(toast(page, "Encargo aceptado")).toBeVisible();

  await actAs(page, "propietario");
  const accepted = await authorizationOf(page, projectId);
  expect(accepted.current).toMatchObject({ evidence_type: "cde", status: "vigente" });
  expect(accepted.pending).toBeNull();
  await page.goto(`/propietario/mis-propiedades/${projectId}`);
  await expect(page.getByText("Anteproyecto").first()).toBeVisible();
});
