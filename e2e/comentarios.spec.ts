import { expect, test, type Page } from "@playwright/test";
import { actAs } from "./support/personas";

/*
 * Comentarios bajo el plano (0091, ADR 0021). En la obra activa (CDE-DEMO-001) Control de Obras
 * marca el plano arquitectónico vigente desde «Comentar»; el contratista responde debajo del
 * plano; el propietario ve el plano y su estado, sin la conversación de la revisión.
 */
const PROJECT = "b0000000-0000-4000-8000-000000000001";
const COMMENT = "E2E: confirmar la cota del lindero este antes del replanteo.";
const REPLY = "E2E: confirmado en sitio, coincide con mensura.";

/** Visor del expediente, con el plano abierto (el primero cargado se abre solo). */
async function openViewer(page: Page, path: string) {
  await page.goto(path);
  const viewer = page.getByRole("region", { name: "Visor de Planos y Documentos" });
  await expect(viewer.getByRole("img", { name: /^Página 1 de/ })).toBeVisible();
  return viewer;
}

/** Abre «Comentarios» debajo del plano. */
async function openComments(page: Page) {
  const summary = page.locator("[data-comments-for] summary");
  await summary.scrollIntoViewIfNeeded();
  await summary.click();
  return page.locator("[data-comments-for]");
}

test("Costasur marca el plano, el contratista responde y el propietario no ve la conversación", async ({
  page,
}) => {
  await test.step("Control de Obras marca el plano desde «Comentar»", async () => {
    await actAs(page, "obras");
    const viewer = await openViewer(page, `/control-obras/proyectos/${PROJECT}`);
    await viewer.getByRole("button", { name: "Comentario", exact: true }).click();
    const sheet = viewer.getByRole("img", { name: /^Página 1 de/ });
    await sheet.scrollIntoViewIfNeeded();
    const box = await sheet.boundingBox();
    if (!box) throw new Error("La página del PDF no tiene caja visible");
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.3);
    // Al poner la marca se abre la columna derecha en «Comentar».
    await expect(viewer.getByRole("tab", { name: "Comentar" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const form = viewer.getByRole("form", { name: "Nuevo comentario" });
    await form.getByRole("textbox", { name: "Texto" }).fill(COMMENT);
    await form.getByRole("button", { name: "Publicar" }).click();
    await expect(form).toBeHidden();
    await expect(page.locator("[data-comments-for]")).toContainText(COMMENT);
  });

  await test.step("el contratista no marca, pero responde debajo del plano", async () => {
    await actAs(page, "contratista");
    const viewer = await openViewer(page, `/contratista/obras-activas?expediente=${PROJECT}`);
    await expect(viewer.getByRole("button", { name: "Comentario", exact: true })).toHaveCount(0);
    const comments = await openComments(page);
    await expect(comments).toContainText(COMMENT);
    const reply = comments.getByRole("textbox", { name: "Responder" }).first();
    await reply.fill(REPLY);
    await reply.press("Enter");
    await expect(comments).toContainText(REPLY);
    await expect(comments).toContainText("Contratista");
  });

  await test.step("el propietario ve el plano, sin comentarios ni respuestas", async () => {
    await actAs(page, "propietario");
    const viewer = await openViewer(page, `/propietario/mis-propiedades/${PROJECT}`);
    await expect(page.locator("[data-comments-for]")).toHaveCount(0);
    await expect(viewer).not.toContainText(COMMENT);
    await expect(viewer).not.toContainText(REPLY);
  });
});
