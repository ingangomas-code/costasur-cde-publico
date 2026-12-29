import { expect, test, type Page } from "@playwright/test";
import { pdfFile } from "./support/pdf";
import { actAs, loginFromEntry } from "./support/personas";
import { expectPhase, registerDecision } from "./support/review";
import {
  completeStage,
  pdfsInReview,
  refreshCrossDwg,
  reviewByApi,
  selectSlotDocument,
  uploadFromCard,
} from "./support/slots";
import { openSection, toast } from "./support/ui";

/** El expediente se llama como el activo: el propietario no escribe otro nombre. */
const PROJECT_TITLE = "Solar Riomar #56 (demo)";
const TITLE_RE = PROJECT_TITLE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Desde la portada del área: menú «Proyectos» → tarjeta del expediente. */
async function openReviewProject(page: Page, base: string) {
  await page
    .getByRole("navigation", { name: "Menú principal" })
    .getByRole("link", { name: "Proyectos", exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`${base}/proyectos$`));
  await page.getByRole("link", { name: new RegExp(TITLE_RE) }).click();
  await expect(page.getByRole("heading", { level: 1, name: PROJECT_TITLE })).toBeVisible();
}

const CONTRACTOR_EMAIL = "contractor.demo@costasur.com";
const LOGBOOK_TITLE = "Excavación de zapatas";
const DEVOLUTION_COMMENT = "Ajustar retiros frontales al reglamento de Costasur.";

/** Portal del arquitecto o del contratista: tarjeta del expediente en «Mis Proyectos». */
async function openPortalProject(page: Page) {
  await page
    .getByRole("button", { name: new RegExp(`Expediente de proyecto ${TITLE_RE}`) })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: PROJECT_TITLE })).toBeVisible();
}

/** Portal del propietario: tarjeta del expediente en «Mis Propiedades». */
async function openOwnerProject(page: Page) {
  await page.getByRole("button", { name: new RegExp(`${TITLE_RE} .*Entrar al proyecto`) }).click();
  await expect(page.getByRole("heading", { level: 1, name: PROJECT_TITLE })).toBeVisible();
}

/** Hoy en Casa de Campo (aaaa-mm-dd), como lo cuenta la base de datos. */
function todayInCasaDeCampo() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());
}

/** Fecha aaaa-mm-dd dentro de `days` días (la fecha de conclusión debe ser futura). */
function inDays(days: number) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

/** Botón de carga del Registro de Obra (comprobante o cronograma) → diálogo → subir. */
async function uploadRegistrationDoc(page: Page, button: string, name: string) {
  await page
    .getByRole("region", { name: "Registro de Obra" })
    .getByRole("button", { name: button })
    .click();
  const dialog = page.getByRole("dialog", { name: "Cargar documento" });
  await dialog.getByLabel("Archivo").setInputFiles(pdfFile(name, name));
  await dialog.getByRole("button", { name: "Subir documento" }).click();
  await expect(dialog).toBeHidden();
}

/** Visor de Planos y Documentos: el documento abierto, con su versión y su estado en la barra. */
function viewer(page: Page) {
  return page.getByRole("region", { name: "Visor de Planos y Documentos" });
}

/*
 * Flujo PRD §16 completo, del solar vacío DEMO-LOTE-006 del seed a la obra activa. Abrir el
 * proyecto ya autoriza al arquitecto (ADR 0018); las cargas van por espacio, con el PDF que se
 * sella y su DWG de cruce (ADR 0019). Cada paso cambia de persona con el selector de la TopBar;
 * las cargas y los dictámenes en bloque van por la API con la misma sesión.
 */
test.describe.configure({ mode: "serial" });

test("PRD §16: del lote vacío a la obra activa con bitácora", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  let projectPath = "";
  let projectId = "";

  await test.step("1. El propietario abre el expediente sobre DEMO-LOTE-006: eso autoriza al arquitecto", async () => {
    await loginFromEntry(page, "propietario");
    const lot = page.getByRole("article").filter({ hasText: "DEMO-LOTE-006" });
    await expect(lot).toContainText("Sin expediente de obra registrado todavía.");
    await lot.getByRole("button", { name: "Iniciar proyecto en esta propiedad" }).click();

    const modal = page.getByRole("dialog", { name: "Iniciar proyecto en mi propiedad" });
    await expect(modal.getByRole("combobox", { name: "Propiedad" })).toContainText("DEMO-LOTE-006");
    // ADR 0018: un solar solo admite obra nueva o limpieza; la obra nueva viene marcada.
    await expect(modal.getByRole("combobox", { name: "Tipo de obra" })).toHaveValue("obra_nueva");
    await modal
      .getByLabel("Correo del arquitecto o del contratista")
      .fill("architect.demo@costasur.com");
    await modal.getByRole("button", { name: "Abrir expediente" }).click();

    await expect(toast(page, "Expediente abierto")).toBeVisible();
    await expect(page).toHaveURL(/\/propietario\/mis-propiedades\/[0-9a-f-]{36}$/);
    projectPath = new URL(page.url()).pathname;
    projectId = projectPath.split("/").at(-1)!;
    await expect(page.getByRole("heading", { name: PROJECT_TITLE })).toBeVisible();
  });

  await test.step("2. El arquitecto acepta el encargo y el expediente pasa a anteproyecto", async () => {
    await actAs(page, "arquitecto");
    await page
      .getByRole("region", { name: "Encargos por aceptar" })
      .getByRole("listitem")
      .filter({ hasText: PROJECT_TITLE })
      .getByRole("button", { name: "Aceptar el encargo" })
      .click();
    await expect(toast(page, "Encargo aceptado")).toBeVisible();
    await openPortalProject(page);
    await expectPhase(page, "Anteproyecto");
    await expect(
      page.getByRole("heading", { name: "Puede someter el anteproyecto" }),
    ).toBeVisible();
  });

  await test.step("3. Cargas por espacio; Revisión Técnica devuelve la planta", async () => {
    // Desde la tarjeta punteada del espacio, como el arquitecto en pantalla.
    await uploadFromCard(page, /^Cargar PDF Planta 1er nivel/, pdfFile("planta-n1-v1.pdf"));
    const docs = page.getByRole("complementary", { name: "Documentos del expediente" });
    await expect(docs.getByRole("button", { name: /^PDF Planta 1er nivel/ })).toContainText("v1");
    // El resto de los espacios obligatorios (PDF y su DWG de cruce) y «no aplica» en los
    // condicionales vacíos, por la API con la misma sesión.
    await completeStage(page, projectId, "ante");
    await page.reload();
    await expect(docs.getByText("Todo cargado: queda la revisión")).toBeVisible();

    await actAs(page, "arquitectura");
    await openReviewProject(page, "/revision-tecnica");
    await expectPhase(page, "Anteproyecto");
    const [plant] = await pdfsInReview(page, projectId, "anteproyecto", ["planta_n1"]);
    expect(plant, "la planta del anteproyecto está en revisión").toBeTruthy();
    await selectSlotDocument(page, "PDF Planta 1er nivel");
    await registerDecision(page, "Devolver", DEVOLUTION_COMMENT);
    await expectPhase(page, "Anteproyecto");
  });

  await test.step("4. El arquitecto sube la v2 y Revisión Técnica aprueba el anteproyecto", async () => {
    await actAs(page, "arquitecto");
    await openPortalProject(page);
    await uploadFromCard(
      page,
      "Cargar una versión nueva de PDF Planta 1er nivel",
      pdfFile("planta-n1-v2.pdf"),
    );
    // Se sella el PDF y el DWG es para cruce: tiene que ir por la misma versión.
    await refreshCrossDwg(page, projectId);

    await actAs(page, "arquitectura");
    await openReviewProject(page, "/revision-tecnica");
    // Las demás láminas por la API; la planta corregida, en pantalla.
    const others = (await pdfsInReview(page, projectId, "anteproyecto")).filter(
      (slot) => slot.sheet_key !== "planta_n1",
    );
    await reviewByApi(page, projectId, "anteproyecto", others);
    await page.reload();
    await expectPhase(page, "Anteproyecto");
    await selectSlotDocument(page, "PDF Planta 1er nivel");
    await expect(viewer(page)).toContainText("v2");
    await registerDecision(page, "Aprobar");
    // R2.3: el anteproyecto completo pasa al Comité de Diseño, no a planos técnicos.
    await expectPhase(page, "Comité de Diseño");
  });

  await test.step("4b. El Comité recomienda y el Directorio aprueba con su carta (R2.3)", async () => {
    // Revisión Técnica, en la misma ficha: recomendación del Comité.
    await openSection(page, /Trámite/);
    const committee = page.getByRole("form", { name: "Recomendación del Comité" });
    await committee.getByRole("radio", { name: "Favorable", exact: true }).check();
    await committee.getByRole("button", { name: "Registrar recomendación" }).click();
    await expect(toast(page, "Recomendación del Comité registrada")).toBeVisible();
    await expectPhase(page, "Directorio de Planificación");

    // Administración General (Directorio, D1): desde la agenda de su portada.
    await actAs(page, "admin");
    const agenda = page.getByRole("list", { name: "Agenda del Comité y el Directorio" });
    await agenda.getByRole("listitem").filter({ hasText: PROJECT_TITLE }).getByRole("link").click();
    await openSection(page, /Trámite/);
    const board = page.getByRole("form", { name: "Decisión del Directorio" });
    await board.getByRole("radio", { name: "Aprobado" }).check();
    await board.getByRole("button", { name: "Registrar decisión" }).click();
    await expect(toast(page, "Anteproyecto aprobado por el Directorio")).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Historial del Comité y el Directorio" }),
    ).toContainText("Directorio de Planificación · Aprobado");
  });

  await test.step("5. Planos técnicos: dictámenes de las disciplinas y sello de Revisión Técnica", async () => {
    await actAs(page, "arquitecto");
    await openPortalProject(page);
    await expectPhase(page, "Planos técnicos");
    await completeStage(page, projectId, "tec");

    // R2.4: programa de áreas del proyecto ejecutivo (sin formulario digital: sin comparación).
    await page.reload();
    await openSection(page, /Trámite/);
    const areas = page.getByRole("form", { name: "Programa de áreas" });
    await areas.getByLabel(/Huella/).fill("320");
    await areas.getByLabel(/Construcción total/).fill("480");
    await areas.getByRole("button", { name: "Declarar programa de áreas" }).click();
    await expect(toast(page, "Programa de áreas coherente")).toBeVisible();

    // [0083] Cada disciplina da su dictamen; Electricidad, en pantalla.
    const [electric] = await pdfsInReview(page, projectId, "planos_tecnicos", ["electrico"]);
    expect(electric, "el plano eléctrico está en revisión").toBeTruthy();
    await actAs(page, "electrica");
    await openReviewProject(page, "/electrica");
    await selectSlotDocument(page, "PDF Eléctrico");
    await registerDecision(page, "Favorable", "Cuadro de cargas conforme.");
    await actAs(page, "hidrosanitaria");
    await reviewByApi(
      page,
      projectId,
      "planos_tecnicos",
      await pdfsInReview(page, projectId, "planos_tecnicos", ["sanitario"]),
    );
    await actAs(page, "paisajismo");
    await reviewByApi(
      page,
      projectId,
      "planos_tecnicos",
      await pdfsInReview(page, projectId, "planos_tecnicos", ["paisajismo"]),
    );

    // Arquitectura sella: el resto por la API y el eléctrico en pantalla, que cierra la etapa.
    await actAs(page, "arquitectura");
    const rest = (await pdfsInReview(page, projectId, "planos_tecnicos")).filter(
      (slot) => slot.sheet_key !== "electrico",
    );
    await reviewByApi(page, projectId, "planos_tecnicos", rest);
    await openReviewProject(page, "/revision-tecnica");
    await expectPhase(page, "Planos técnicos");
    await selectSlotDocument(page, "PDF Eléctrico");
    await expect(viewer(page)).toContainText("Electricidad: favorable");
    await registerDecision(page, "Aprobar");
    await expectPhase(page, "Inicio de obra");
  });

  await test.step("6a. El propietario autoriza al contratista y este solicita el inicio de obra", async () => {
    await actAs(page, "propietario");
    await openOwnerProject(page);
    await expect(page).toHaveURL(new RegExp(`${projectPath}$`));
    await expectPhase(page, "Inicio de obra");
    await openSection(page, /Trámite/);
    await page.getByRole("textbox", { name: "Correo del contratista" }).fill(CONTRACTOR_EMAIL);
    await page.getByRole("button", { name: "Autorizar contratista" }).click();
    await expect(toast(page, "Contratista autorizado")).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: CONTRACTOR_EMAIL })).toBeVisible();

    await actAs(page, "contratista");
    await openPortalProject(page);
    await openSection(page, /Agenda y supervisión/);
    await expect(page.getByRole("button", { name: "Añadir a Bitácora" })).toBeDisabled();

    // R3.1: Registro de Obra 01.05 — datos, comprobante de la tasa, cronograma y aceptación.
    await openSection(page, /Trámite/);
    const registration = page.getByRole("region", { name: "Registro de Obra" });
    const data = registration.getByRole("form", { name: "Datos del Registro de Obra" });
    await data.getByLabel(/Fecha estimada de conclusión/).fill(inDays(300));
    await data.getByLabel(/RNC o cédula/).fill("1-00-00000-1");
    await data.getByLabel(/Representante/).fill("Ing. Tomás Rivas Almonte");
    await data.getByLabel(/Código en la plataforma/).fill("PC-2026-0042");
    await data.getByRole("button", { name: "Guardar datos" }).click();
    await expect(toast(page, "Registro de Obra guardado")).toBeVisible();
    await uploadRegistrationDoc(page, "Subir comprobante", "comprobante-tasa-e2e.pdf");
    await uploadRegistrationDoc(page, "Subir cronograma", "cronograma-e2e.pdf");
    await registration.getByRole("button", { name: "Acepto el Registro de Obra" }).click();
    await expect(toast(page, "Registro de Obra aceptado")).toBeVisible();

    await openSection(page, /Agenda y supervisión/);
    await page.getByRole("button", { name: "Solicitar Inicio de Obra" }).click();
    const request = page.getByRole("form", { name: "Solicitar inicio de obra" });
    await request.getByLabel("Descripción").fill("Solicitud de inicio de obra del expediente E2E.");
    await request.getByRole("button", { name: "Enviar al expediente" }).click();
    await expect(
      toast(page, "Solicitud de inicio de obra enviada a Control de Obras."),
    ).toBeVisible();
  });

  await test.step("6b. El propietario acepta el Registro de Obra; Control verifica y aprueba el inicio", async () => {
    await actAs(page, "propietario");
    await openOwnerProject(page);
    await openSection(page, /Trámite/);
    const owned = page.getByRole("region", { name: "Registro de Obra" });
    await owned.getByRole("button", { name: "Acepto el Registro de Obra" }).click();
    await expect(toast(page, "Registro de Obra aceptado")).toBeVisible();

    await actAs(page, "obras");
    await openReviewProject(page, "/control-obras");
    await openSection(page, /Trámite/);
    const registration = page.getByRole("region", { name: "Registro de Obra" });
    await registration
      .getByRole("form", { name: "Registrar: No objeción interna" })
      .getByRole("button", { name: "Registrar" })
      .click();
    await expect(toast(page, "No objeción registrada")).toBeVisible();
    await registration
      .getByRole("form", { name: "Registrar: Reunión de inicio en sitio" })
      .getByRole("button", { name: "Registrar" })
      .click();
    await expect(toast(page, "Reunión en sitio registrada")).toBeVisible();
    await expect(registration.getByText("Listo para la licencia")).toBeVisible();

    const card = page
      .getByRole("article")
      .filter({ hasText: "Solicitud de inicio de obra del expediente E2E." });
    await card.getByRole("button", { name: "Aprobar e iniciar obra" }).click();
    const dialog = page.getByRole("dialog", { name: "Aprobar solicitud" });
    await expect(dialog).toContainText("El expediente pasará a obra activa");
    await dialog.getByRole("button", { name: "Aprobar solicitud" }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("main").getByText("Obra activa", { exact: true }).first(),
    ).toBeVisible();
  });

  await test.step("7. El contratista registra una visita y el propietario ve fase y siguiente paso", async () => {
    await actAs(page, "contratista");
    await openPortalProject(page);
    await openSection(page, /Agenda y supervisión/);
    await page.getByRole("button", { name: "Añadir a Bitácora" }).click();
    const entry = page.getByRole("form", { name: "Registrar visita en bitácora" });
    await entry.getByLabel("Título").fill(LOGBOOK_TITLE);
    await entry.getByLabel("Clima").fill("Soleado");
    await entry.getByLabel("Descripción").fill("Replanteo y excavación de zapatas del eje A.");
    await entry.getByRole("button", { name: "Enviar al expediente" }).click();
    await expect(toast(page, "Entrada de bitácora guardada en el expediente.")).toBeVisible();
    await openSection(page, /Historial/);
    await expect(page.getByRole("tabpanel", { name: /^Bitácora/ })).toContainText(LOGBOOK_TITLE);

    await actAs(page, "propietario");
    await openOwnerProject(page);
    await expect(page).toHaveURL(new RegExp(`${projectPath}$`));
    await expectPhase(page, "Obra activa");
    // El CDE revisa e inspecciona: el propietario ve la fase y el siguiente paso, no un porcentaje.
    await openSection(page, /Trámite/);
    const main = page.getByRole("main");
    await expect(main).toContainText("Siguiente paso");
    await expect(main).toContainText(
      "Control de Obras inspecciona que la obra cumpla la normativa",
    );
    await expect(main).not.toContainText("Avance físico");
  });

  await test.step("8. Mensura: el contratista solicita el replanteo y Mensura lo verifica", async () => {
    const LIMITS = "Replanteo de límites del solar y cota de NPT";
    await actAs(page, "contratista");
    await openPortalProject(page);
    await openSection(page, /Agenda y supervisión/);
    const survey = page.getByRole("region", { name: "Puntos de control de Mensura" });
    await survey.getByRole("button", { name: `Solicitar: ${LIMITS}` }).click();
    const request = survey.getByRole("form", { name: `Solicitar inspección: ${LIMITS}` });
    await request
      .getByLabel(/Qué se verifica/)
      .fill("Linderos estacados; listos para el replanteo.");
    await request.getByRole("button", { name: "Solicitar inspección" }).click();
    await expect(toast(page, "Inspección de mensura solicitada")).toBeVisible();

    await actAs(page, "mensura");
    await openReviewProject(page, "/mensura");
    await openSection(page, /Agenda y supervisión/);
    const team = page.getByRole("region", { name: "Puntos de control de Mensura" });
    await team.getByRole("button", { name: `Programar: ${LIMITS}` }).click();
    const schedule = team.getByRole("form", { name: `Programar inspección: ${LIMITS}` });
    await schedule.getByLabel(/Fecha de la inspección/).fill(todayInCasaDeCampo());
    // En domingo (o antes de lo pedido) el formulario pide confirmar que se coordinó. Se espera
    // a que el formulario reaccione a la fecha: o pide la confirmación o habilita «Programar».
    const coordinated = schedule.getByRole("checkbox", { name: "Lo coordiné con el contratista" });
    const program = schedule.getByRole("button", { name: "Programar" });
    await expect
      .poll(async () => (await coordinated.isVisible()) || (await program.isEnabled()))
      .toBe(true);
    if (await coordinated.isVisible()) await coordinated.check();
    await program.click();
    await expect(toast(page, "Inspección programada")).toBeVisible();
    await team.getByRole("button", { name: `Registrar resultado: ${LIMITS}` }).click();
    await team
      .getByRole("form", { name: `Registrar resultado: ${LIMITS}` })
      .getByRole("button", { name: "Registrar resultado" })
      .click();
    await expect(toast(page, "Resultado registrado")).toBeVisible();
    await expect(team.getByText("1 de 6")).toBeVisible();
  });

  await test.step("9. Prórroga: el contratista la pide con cronograma nuevo y el Directorio la aprueba", async () => {
    await actAs(page, "contratista");
    await openPortalProject(page);
    await openSection(page, /Agenda y supervisión/);
    const validity = page.getByRole("region", { name: "Vigencia de la licencia" });
    await expect(validity.getByText(/^Vigente · \d+ días$/)).toBeVisible();
    await validity.getByRole("button", { name: "Pedir prórroga" }).click();
    const form = validity.getByRole("form", { name: "Pedir prórroga" });
    await form.getByLabel(/Justificación/).fill("Retraso por suministro de acero estructural.");
    await form.getByRole("button", { name: "Subir cronograma nuevo" }).click();
    const dialog = page.getByRole("dialog", { name: "Cargar documento" });
    await dialog
      .getByLabel("Archivo")
      .setInputFiles(pdfFile("cronograma-prorroga.pdf", "Cronograma"));
    await dialog.getByRole("button", { name: "Subir documento" }).click();
    await expect(dialog).toBeHidden();
    await form.getByRole("button", { name: "Pedir prórroga" }).click();
    await expect(toast(page, "Prórroga enviada al Directorio de Planificación")).toBeVisible();
    await expect(validity.getByText("Pendiente del Directorio")).toBeVisible();

    await actAs(page, "admin");
    const inbox = page.getByRole("region", { name: "Prórrogas de licencia" });
    const row = inbox.getByRole("listitem").filter({ hasText: "Retraso por suministro de acero" });
    await row.getByRole("button", { name: "Aprobar" }).click();
    await expect(toast(page, "Prórroga aprobada")).toBeVisible();
    await expect(row).toBeHidden();
  });

  await test.step("10. Modificación con la obra activa: nueva versión revisada sin detener la obra", async () => {
    await actAs(page, "arquitecto");
    await openPortalProject(page);
    await openSection(page, /Trámite/);
    const card = page.getByRole("region", { name: "Modificaciones del proyecto" });
    await card.getByRole("button", { name: "Solicitar modificación" }).click();
    const form = card.getByRole("form", { name: "Solicitar modificación" });
    await form.getByLabel(/Motivo/).fill("Reforzar la losa del segundo nivel.");
    await form.getByRole("button", { name: "Solicitar modificación" }).click();
    await expect(toast(page, "Modificación abierta")).toBeVisible();
    // Con la modificación abierta, el plano aprobado admite versión nueva desde su espacio.
    await openSection(page, /Visor de Planos/);
    await uploadFromCard(
      page,
      "Cargar una versión nueva de PDF Estructural",
      pdfFile("plano-estructural-v2.pdf"),
    );
    await refreshCrossDwg(page, projectId);
    await openSection(page, /Trámite/);
    await expect(card.getByText(/· v2$/)).toBeVisible();

    // [0084] Con la modificación abierta, el contratista también carga versiones nuevas.
    await actAs(page, "contratista");
    await openPortalProject(page);
    await expect(
      page.getByRole("button", { name: "Cargar una versión nueva de PDF Estructural" }),
    ).toBeVisible();

    await actAs(page, "arquitectura");
    await openReviewProject(page, "/revision-tecnica");
    await expectPhase(page, "Obra activa");
    const [structural] = await pdfsInReview(page, projectId, "planos_tecnicos", ["estructural"]);
    expect(structural, "la versión nueva del estructural está en revisión").toBeTruthy();
    await selectSlotDocument(page, "PDF Estructural");
    await registerDecision(page, "Aprobar", "Refuerzo conforme.");
    await openSection(page, /Trámite/);
    const reviewed = page.getByRole("region", { name: "Modificaciones del proyecto" });
    await expect(reviewed.getByText("Aprobada")).toBeVisible();
    await expectPhase(page, "Obra activa");
  });

  await test.step("11. Control de Obras sanciona con el catálogo y registra el pago", async () => {
    await actAs(page, "obras");
    await openReviewProject(page, "/control-obras");
    await openSection(page, /Reportes e incidencias/);
    const card = page.getByRole("region", { name: "Sanciones del expediente" });
    await card.getByRole("button", { name: "Registrar infracción" }).click();
    const form = card.getByRole("form", { name: "Registrar infracción" });
    await form.getByLabel(/Infracción/).selectOption("M-9.3-17");
    await expect(form.getByRole("note")).toContainText("sábados no se trabaja");
    await form.getByLabel(/Observación/).fill("Trabajos con equipo ruidoso un sábado.");
    await form.getByRole("button", { name: "Registrar sanción" }).click();
    await expect(toast(page, "Sanción registrada")).toBeVisible();
    const row = card.getByRole("listitem").filter({ hasText: "M-9.3-17" });
    await expect(row.getByText("Pendiente de pago")).toBeVisible();
    await row.getByRole("button", { name: /^Registrar pago/ }).click();
    // Registrar un pago no se deshace: se confirma en un diálogo.
    const confirm = page.getByRole("dialog", { name: "¿Registrar el pago?" });
    await confirm.getByRole("button", { name: "Registrar pago" }).click();
    await expect(toast(page, "Pago registrado")).toBeVisible();
    await expect(row.getByText("Saldada")).toBeVisible();
  });

  await test.step("12. Cierre: el contratista lo pide; con Mensura pendiente, Control aún no cierra", async () => {
    await actAs(page, "contratista");
    await openPortalProject(page);
    await openSection(page, /Trámite/);
    const closure = page.getByRole("region", { name: "Cierre de obra" });
    await closure.getByRole("button", { name: "Solicitar cierre de obra" }).click();
    await expect(toast(page, "Cierre de obra solicitado")).toBeVisible();
    await expect(closure.getByRole("list", { name: "Requisitos del cierre" })).toBeVisible();

    await actAs(page, "obras");
    await openReviewProject(page, "/control-obras");
    await openSection(page, /Trámite/);
    const control = page.getByRole("region", { name: "Cierre de obra" });
    await control
      .getByRole("form", { name: "Registrar inspección de escombros" })
      .getByRole("button", { name: "Registrar" })
      .click();
    await expect(toast(page, "Inspección de escombros registrada")).toBeVisible();
    await expect(control.getByRole("list", { name: "Otros pendientes del cierre" })).toContainText(
      "Mensura:",
    );
    // 0084: se cierra con el Certificado de Terminación; con pendientes no queda listo.
    await expect(control).not.toContainText("Listo para cerrar");
  });
});
