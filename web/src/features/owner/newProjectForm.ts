import type { ProjectType } from "@cde/shared";
import type { CreateProjectInput } from "../projects/api";

/*
 * Formulario «Iniciar proyecto en mi propiedad» (OwnerDashboard del MVP). La validación de la
 * UI solo evita viajes inútiles: quién puede abrir el expediente y si el arquitecto existe lo
 * decide app.create_project en la BD.
 */

/** Límite de la API (CDE_MAX_UPLOAD_MB por defecto). */
export const MAX_LETTER_BYTES = 50 * 1024 * 1024;
export const LETTER_ACCEPT = ".pdf,.docx,.png,.jpg,.jpeg";
const LETTER_EXTENSIONS = ["pdf", "docx", "png", "jpg", "jpeg"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface NewProjectForm {
  propertyId: string;
  projectType: ProjectType;
  architectEmail: string;
  letter: File | null;
}

export type NewProjectErrors = Partial<Record<keyof NewProjectForm, string>>;

export function emptyNewProjectForm(propertyId = ""): NewProjectForm {
  return { propertyId, projectType: "obra_nueva", architectEmail: "", letter: null };
}

export function validateNewProject(form: NewProjectForm): NewProjectErrors {
  const errors: NewProjectErrors = {};
  if (!form.propertyId) errors.propertyId = "Selecciona la propiedad.";
  const email = form.architectEmail.trim();
  if (!email) errors.architectEmail = "Indica el correo del arquitecto.";
  else if (!EMAIL.test(email)) errors.architectEmail = "El correo no es válido.";
  // La carta es opcional (R2.1): quien abre el expediente es el propietario y puede autorizar a
  // su profesional en la ficha, sin carta. Si la adjunta, se valida.
  if (!form.letter) return errors;
  if (form.letter.size > MAX_LETTER_BYTES)
    errors.letter = "La carta de autorización supera el límite de 50 MB.";
  else if (!LETTER_EXTENSIONS.includes(extension(form.letter.name)))
    errors.letter = "Formato no admitido: PDF, DOCX, PNG o JPG.";
  return errors;
}

function extension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

/**
 * El expediente se llama como el activo (la villa o el solar con su número): el propietario no
 * escribe otro nombre.
 */
export function toCreateInput(form: NewProjectForm, propertyName?: string): CreateProjectInput {
  return {
    propertyId: form.propertyId,
    title: propertyName?.trim() || "Proyecto Costasur",
    projectType: form.projectType,
    architectEmail: form.architectEmail.trim(),
  };
}
