import { expect, test, type Locator, type Page } from "@playwright/test";
import { recordApiResponses } from "./support/leaks";
import { loginFromEntry, switchProfile } from "./support/personas";

/*
 * Centro documental: Revisión Técnica anota el anteproyecto v2 de CDE-DEMO-002 (documento
 * visible al propietario) con una anotación interna y otra publicada, desde «Otros documentos
 * del expediente» (pestaña «Trámite»). El propietario ve los planos y su estado, no la
 * conversación de la revisión (ADR 0021): ninguna llega a su pantalla, y la interna tampoco a
 * las respuestas de la API.
 */
const DOCUMENT = "Anteproyecto de ampliación";
const INTERNAL_NOTE = "E2E interna: revisar cota de la piscina con Hidrosanitaria.";
const PUBLISHED_NOTE = "E2E publicada: anteproyecto conforme para el propietario.";
const SEED_PUBLISHED = "Anteproyecto aprobado por Revisión Técnica.";
const SEED_INTERNAL_V1 = "Retiro lateral insuficiente (mínimo 3 m).";

/** «Ver» del documento en «Otros documentos del expediente» (pestaña «Trámite») → su visor PDF. */
async function openViewer(page: Page): Promise<Locator> {
  await page
    .getByRole("tablist", { name: "Secciones del expediente" })
    .getByRole("tab", { name: /Trámite/ })
    .click();
  const row = page
    .getByRole("listitem")
    .filter({ hasText: DOCUMENT })
    .filter({ has: page.getByRole("button", { name: "Ver", exact: true }) })
    .first();
  await row.getByRole("button", { name: "Ver", exact: true }).click();
  const viewer = page.getByRole("region", { name: `Visor: ${DOCUMENT}` });
  await expect(viewer.getByRole("img", { name: "Página 1 de 1" })).toBeVisible();
  await expect(viewer).toContainText("v2 · anteproyecto_v2.pdf");
  return viewer;
}

/** Herramienta «Comentario» → clic en la página → texto y visibilidad → guardar. */
async function addComment(
  page: Page,
  viewer: Locator,
  text: string,
  visibility: string,
  at: number,
) {
  const tool = viewer
    .getByRole("toolbar", { name: "Herramientas de anotación" })
    .getByRole("button", { name: "Comentario", exact: true });
  // La herramienta queda activa tras guardar: solo se pulsa si no lo está.
  if ((await tool.getAttribute("aria-pressed")) !== "true") await tool.click();
  await expect(tool).toHaveAttribute("aria-pressed", "true");
  const pageImage = viewer.getByRole("img", { name: "Página 1 de 1" });
  // El clic va por coordenadas: la página tiene que estar en pantalla.
  await pageImage.scrollIntoViewIfNeeded();
  const box = await pageImage.boundingBox();
  if (!box) throw new Error("La página del PDF no tiene caja visible");
  await page.mouse.click(box.x + box.width * at, box.y + box.height * 0.3);

  const form = viewer.getByRole("form", { name: "Nueva anotación" });
  await form.getByRole("textbox", { name: "Texto" }).fill(text);
  await form.getByRole("combobox", { name: "Visibilidad" }).selectOption({ label: visibility });
  await form.getByRole("button", { name: "Guardar anotación" }).click();
  await expect(form).toBeHidden();
  await expect(annotationList(viewer)).toContainText(text);
}

function annotationList(viewer: Locator) {
  return viewer.getByRole("complementary", { name: "Anotaciones del documento" });
}

test("visor PDF: las anotaciones de Revisión Técnica no llegan al propietario", async ({
  page,
}) => {
  await test.step("Revisión Técnica anota el anteproyecto (interna y publicada)", async () => {
    await loginFromEntry(page, "arquitectura");
    await page
      .getByRole("navigation", { name: "Menú principal" })
      .getByRole("link", { name: "Proyectos", exact: true })
      .click();
    await page.getByRole("link", { name: /CDE-DEMO-002/ }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: /Ampliación: terraza y piscina/ }),
    ).toBeVisible();

    const viewer = await openViewer(page);
    await expect(annotationList(viewer)).toContainText(SEED_PUBLISHED);
    await addComment(
      page,
      viewer,
      INTERNAL_NOTE,
      "Interna · Solo el equipo interno del expediente",
      0.3,
    );
    await addComment(
      page,
      viewer,
      PUBLISHED_NOTE,
      "Publicada · Visible también para el propietario",
      0.7,
    );

    const list = annotationList(viewer);
    const internal = list.getByRole("listitem").filter({ hasText: INTERNAL_NOTE });
    await expect(
      internal.getByRole("combobox", { name: "Visibilidad de la anotación" }),
    ).toHaveValue("internal");
    await expect(
      viewer.getByRole("button", { name: `Comentario: ${INTERNAL_NOTE}` }),
    ).toBeVisible();
  });

  await test.step("El propietario ve los planos y su estado, sin la conversación", async () => {
    await switchProfile(page, "propietario");
    const api = recordApiResponses(page);
    await page.getByRole("button", { name: /CDE-DEMO-002 .*Entrar al proyecto/ }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: /Ampliación: terraza y piscina/ }),
    ).toBeVisible();
    const main = page.getByRole("main");
    await expect(main.getByRole("region", { name: "Visor de Planos y Documentos" })).toBeVisible();
    await main
      .getByRole("tablist", { name: "Secciones del expediente" })
      .getByRole("tab", { name: /Trámite/ })
      .click();
    await expect(main.getByText("Siguiente paso")).toBeVisible();
    // Ni en pantalla (sin comentarios ni lista de anotaciones)…
    await expect(main).not.toContainText(PUBLISHED_NOTE);
    await expect(main).not.toContainText(INTERNAL_NOTE);
    await expect(page.locator("[data-comments-for]")).toHaveCount(0);
    // …ni las internas en las respuestas de la API (la v1 devuelta trae una del seed).
    expect(await api.leaked([INTERNAL_NOTE, SEED_INTERNAL_V1])).toEqual([]);
    api.stop();
  });
});
