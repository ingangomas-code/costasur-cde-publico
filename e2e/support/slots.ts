import { expect, type Page } from "@playwright/test";
import { pdfFile } from "./pdf";
import { toast } from "./ui";

/*
 * Espacios documentales (ADR 0019) en la E2E. Las cargas en bloque van por la API con la sesión
 * de la persona activa (la misma cookie que la interfaz); las acciones que se quieren probar en
 * pantalla usan las tarjetas de la columna «Documentos del expediente».
 */

interface SlotDoc {
  id: string;
  title: string;
  version_id: string;
  version_number: number;
}

export interface Slot {
  key: string;
  stage: "anteproyecto" | "planos_tecnicos";
  sheet_key: string;
  label: string;
  format: "pdf" | "dwg" | "ifc" | "imagen";
  rule: "obligatorio" | "condicional" | "opcional";
  status: string;
  multiple: boolean;
  instance_id: string | null;
  waiver: unknown;
  pdf_version: number | null;
  documents: SlotDoc[];
}

interface Slots {
  phase: string;
  stages: { stage: Slot["stage"]; state: string }[];
  slots: Slot[];
}

export async function slotsOf(page: Page, projectId: string): Promise<Slots> {
  const response = await page.request.get(`/api/projects/${projectId}/slots`);
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as Slots;
}

/** Un DXF mínimo y distinto por nombre (la API rechaza dos archivos con la misma huella). */
export function dxfFile(name: string) {
  const text = ["0", "SECTION", "2", "ENTITIES", "0", "ENDSEC", "999", name, "0", "EOF", ""];
  return { name: `${name}.dxf`, mimeType: "image/vnd.dxf", buffer: Buffer.from(text.join("\n")) };
}

/** Carga (o versión siguiente) en un espacio por la API, sometida a revisión. */
export async function uploadSlot(page: Page, projectId: string, slot: Slot, name: string) {
  const file = slot.format === "dwg" ? dxfFile(name) : pdfFile(`${name}.pdf`, name);
  // El archivo al final: el servidor lee primero los campos.
  const multipart: Record<string, string | typeof file> = { submit: "true" };
  if (slot.instance_id) multipart.instanceId = slot.instance_id;
  multipart.file = file;
  const response = await page.request.post(`/api/projects/${projectId}/slot-files/${slot.key}`, {
    multipart,
  });
  expect(response.status(), await response.text()).toBeLessThan(300);
}

/**
 * Completa la etapa en curso como lo haría el arquitecto: marca «no aplica» las hojas
 * condicionales vacías y carga cada espacio obligatorio que falta (primero los PDF y luego sus
 * DWG de cruce, que siguen la versión del PDF).
 */
export async function completeStage(page: Page, projectId: string, prefix: string) {
  const data = await slotsOf(page, projectId);
  const stage = data.stages.find((item) => item.state === "actual")?.stage;
  expect(stage, "hay una etapa de planos en curso").toBeTruthy();
  const inStage = data.slots.filter((slot) => slot.stage === stage && !slot.multiple);

  const waived = new Set<string>();
  for (const slot of inStage) {
    const sheet = inStage.filter(
      (other) => other.sheet_key === slot.sheet_key && other.instance_id === slot.instance_id,
    );
    const empty = sheet.every((other) => other.documents.length === 0);
    if (slot.rule !== "condicional" || slot.waiver || !empty || waived.has(slot.sheet_key))
      continue;
    waived.add(slot.sheet_key);
    const response = await page.request.post(
      `/api/projects/${projectId}/slots/${stage}/${slot.sheet_key}/no-aplica`,
      { data: { reason: "No aplica en esta obra (prueba E2E)" } },
    );
    expect(response.ok(), await response.text()).toBe(true);
  }

  const missing = inStage
    .filter((slot) => slot.rule === "obligatorio" && slot.status === "falta")
    .sort((a, b) => Number(a.format === "dwg") - Number(b.format === "dwg"));
  for (const slot of missing) {
    await uploadSlot(page, projectId, slot, `${prefix}-${slot.sheet_key}-${slot.format}`);
  }
}

/** Pone al día los DWG de cruce cuyo PDF ya va por una versión más nueva. */
export async function refreshCrossDwg(page: Page, projectId: string) {
  const data = await slotsOf(page, projectId);
  for (const slot of data.slots.filter(
    (s) => s.format === "dwg" && s.status === "desactualizado",
  )) {
    await uploadSlot(page, projectId, slot, `cruce-${slot.sheet_key}-v${slot.pdf_version}`);
  }
}

/** PDF en revisión de una etapa (opcionalmente solo algunas hojas). */
export async function pdfsInReview(
  page: Page,
  projectId: string,
  stage: Slot["stage"],
  sheets?: string[],
) {
  const data = await slotsOf(page, projectId);
  return data.slots.filter(
    (slot) =>
      slot.stage === stage &&
      slot.format === "pdf" &&
      slot.status === "en_revision" &&
      slot.documents.length > 0 &&
      (!sheets || sheets.includes(slot.sheet_key)),
  );
}

/**
 * Dictamen por la API con la persona activa: «aprobado» de Arquitectura sella; el mismo valor de
 * un departamento de disciplina es su dictamen favorable (0083).
 */
export async function reviewByApi(
  page: Page,
  projectId: string,
  stage: Slot["stage"],
  slots: Slot[],
  decision: "aprobado" | "devuelto" = "aprobado",
) {
  for (const slot of slots) {
    for (const document of slot.documents) {
      const response = await page.request.post(`/api/projects/${projectId}/reviews`, {
        data: { documentVersionId: document.version_id, stage, decision },
      });
      expect(response.status(), await response.text()).toBe(201);
    }
  }
}

/** Carga desde una tarjeta de la columna izquierda del visor (selector de archivos nativo). */
export async function uploadFromCard(
  page: Page,
  button: string | RegExp,
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  const column = page.getByRole("complementary", { name: "Documentos del expediente" });
  const chooser = page.waitForEvent("filechooser");
  await column.getByRole("button", { name: button }).first().click();
  await (await chooser).setFiles(file);
  await expect(toast(page, "Archivo cargado")).toBeVisible();
}

/** Escapa un texto para usarlo dentro de una expresión regular. */
export function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Abre un plano en el visor de tres columnas, el mismo para todos los perfiles (p. ej.
 * «PDF Planta 1er nivel»). Quien dictamina lo hace en la columna derecha, sobre ese plano.
 */
export async function selectSlotDocument(page: Page, name: string) {
  const column = page.getByRole("complementary", { name: "Documentos del expediente" });
  const button = column
    .getByRole("button", { name: new RegExp(`^${escapeRegExp(name)}(\\s|$)`) })
    .first();
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}
