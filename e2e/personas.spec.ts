import { expect, test } from "@playwright/test";
import { recordApiResponses } from "./support/leaks";
import { PERSONAS, loginFromEntry } from "./support/personas";

const ACCESS_PENDING = "Acceso pendiente de autorización";

/*
 * Matriz de personas en la interfaz: cada una de las 13 entra desde la pantalla de entrada,
 * aterriza en su área y no puede abrir el área de otro rol. Solo lectura: no cambia la base.
 */
test.describe("Matriz de personas", () => {
  for (const persona of PERSONAS) {
    test(`${persona.label}: aterriza en ${persona.home} y no entra en ${persona.forbidden}`, async ({
      page,
    }) => {
      await loginFromEntry(page, persona.value);
      await expect(page.getByRole("heading", { level: 1, name: persona.heading })).toBeVisible();
      await expect(
        page.getByRole("combobox", { name: "Cambiar perfil de demostración" }),
      ).toHaveValue(persona.value);
      await expect(page.getByRole("navigation", { name: "Menú principal" })).toBeVisible();
      await expect(page.getByRole("heading", { name: ACCESS_PENDING })).toHaveCount(0);

      await page.goto(persona.forbidden);
      await expect(page.getByRole("heading", { name: ACCESS_PENDING })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Menú principal" })).toHaveCount(0);
    });
  }

  test("sin sesión, una ruta interna vuelve a la pantalla de entrada", async ({ page }) => {
    await page.goto("/control-obras/proyectos");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByLabel("Perfil de Demostración")).toBeVisible();
  });
});

test.describe("Propietario: sin dashboard global ni información interna", () => {
  test("solo ve «Mis Propiedades» y las áreas internas le muestran acceso pendiente", async ({
    page,
  }) => {
    await loginFromEntry(page, "propietario");
    const menu = page.getByRole("navigation", { name: "Menú principal" });
    // El texto incluye el nombre del icono (Material Symbols): se compara el nombre accesible.
    const links = menu.getByRole("list").getByRole("link");
    await expect(links).toHaveCount(1);
    await expect(links.first()).toHaveAccessibleName("Mis Propiedades");

    for (const path of [
      "/admin",
      "/admin/dashboard",
      "/revision-tecnica",
      "/control-obras/proyectos/b0000000-0000-4000-8000-000000000001",
      "/gobernanza",
      "/arquitecto/mis-proyectos",
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: ACCESS_PENDING }), path).toBeVisible();
    }
  });

  test("CDE-DEMO-001 (obra activa): ni revisiones, ni incidencias, ni documentos internos", async ({
    page,
  }) => {
    // Textos internos del seed (db/seed/01_demo.sql y 02_expedientes_documentos.sql).
    const internal = [
      "Planos coordinados con estructura e instalaciones.", // comentario de revisión
      "Revisión de drenaje pendiente", // incidencia
      "La revisión hidrosanitaria del sector norte", // descripción de la incidencia
      "Formulario de inicio de obra", // documento no visible al propietario
      "Informe de inspección técnica", // documento interno de Control de Obras
      "Fisura menor en viga V-3", // hallazgos de la inspección
      "Fisura en viga V-3: seguimiento", // anotación interna
      "Verificación de niveles y replanteo", // solicitud del contratista
    ];

    await loginFromEntry(page, "propietario");
    const api = recordApiResponses(page);
    await page.getByRole("button", { name: /CDE-DEMO-001 .*Entrar al proyecto/ }).click();
    const main = page.getByRole("main");
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Punta Aguila I #51 (demo) — Expediente Integral",
      }),
    ).toBeVisible();
    // Lo visible sí está: el expediente cargó por completo antes de buscar lo que no debe estar.
    // [ADR 0021] Los planos en el visor; lo demás que le es visible, en Documentación; su
    // trámite y la línea de tiempo, en la pestaña «Trámite» (sin agenda ni reportes).
    const viewer = main.getByRole("region", { name: "Visor de Planos y Documentos" });
    await expect(viewer).toContainText("PDF Planta 1er nivel");
    await viewer.getByRole("button", { name: /^Documentación/ }).click();
    await expect(viewer).toContainText("Reporte de avance — septiembre");
    const tabs = main.getByRole("tablist", { name: "Secciones del expediente" });
    await expect(tabs.getByRole("tab")).toHaveText([/Visor de Planos y Documentos/, /Trámite/]);
    await tabs.getByRole("tab", { name: /Trámite/ }).click();
    await expect(page.getByRole("heading", { name: "Línea de tiempo" })).toBeVisible();

    for (const text of internal) await expect(main, text).not.toContainText(text);
    await expect(page.getByRole("heading", { name: "Dictámenes registrados" })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: /Incidencias/ })).toHaveCount(0);
    await expect(page.getByRole("form", { name: "Decisión de revisión" })).toHaveCount(0);

    expect(await api.count()).toBeGreaterThan(0);
    expect(await api.leaked(internal), "textos internos en respuestas de la API").toEqual([]);
    api.stop();
  });

  test("CDE-DEMO-002 (en revisión): sin comentarios de revisión ni planos no publicados", async ({
    page,
  }) => {
    const internal = [
      "El retiro lateral de la piscina es menor de 3 m.", // devolución de Revisión Técnica
      "Retiros corregidos. Se habilitan los planos técnicos.", // comentario de aprobación
      "Carta conforme: firma del propietario", // comentario sobre la carta
      "Retiro lateral insuficiente", // anotación interna sobre la v1
      "Plano eléctrico: iluminación y bombas", // plano no visible al propietario
    ];

    await loginFromEntry(page, "propietario");
    const api = recordApiResponses(page);
    await page.getByRole("button", { name: /CDE-DEMO-002 .*Entrar al proyecto/ }).click();
    const main = page.getByRole("main");
    await expect(
      page.getByRole("heading", { level: 1, name: /Ampliación: terraza y piscina/ }),
    ).toBeVisible();
    // [ADR 0021] El anteproyecto (fuera de los espacios) está en Documentación; el trámite y la
    // línea de tiempo, en su pestaña.
    const viewer = main.getByRole("region", { name: "Visor de Planos y Documentos" });
    await viewer.getByRole("button", { name: /^Documentación/ }).click();
    await expect(viewer).toContainText("Anteproyecto de ampliación");
    await main
      .getByRole("tablist", { name: "Secciones del expediente" })
      .getByRole("tab", { name: /Trámite/ })
      .click();
    await expect(page.getByRole("heading", { name: "Línea de tiempo" })).toBeVisible();

    for (const text of internal) await expect(main, text).not.toContainText(text);
    await expect(page.getByRole("heading", { name: "Dictámenes registrados" })).toHaveCount(0);

    expect(await api.leaked(internal), "textos internos en respuestas de la API").toEqual([]);
    api.stop();
  });
});
