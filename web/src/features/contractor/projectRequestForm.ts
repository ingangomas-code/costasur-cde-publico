import type { CreateContractorProjectRequestInput, ProjectType } from "@cde/shared";

/*
 * «Nuevo proyecto» del contratista (ContractorNewProjectModal del MVP). Va a Legal y a Control
 * de Obras en paralelo; ninguna obra se activa hasta completar ambas validaciones
 * (app.review_contractor_project_request).
 */

export interface ProjectRequestForm {
  propertyReference: string;
  projectTitle: string;
  projectType: ProjectType;
  estimatedDuration: string;
  ownerName: string;
  ownerEmail: string;
  architectEmail: string;
  companyName: string;
  companyPhone: string;
  workItems: string;
}

export type ProjectRequestErrors = Partial<Record<keyof ProjectRequestForm, string>>;

export const EMPTY_PROJECT_REQUEST: ProjectRequestForm = {
  propertyReference: "",
  projectTitle: "",
  projectType: "remodelacion",
  estimatedDuration: "",
  ownerName: "",
  ownerEmail: "",
  architectEmail: "",
  companyName: "",
  companyPhone: "",
  workItems: "",
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Límites de la API (api/src/routes/contractor-project-requests.ts). */
const LIMITS: Partial<Record<keyof ProjectRequestForm, number>> = {
  propertyReference: 60,
  projectTitle: 200,
  estimatedDuration: 120,
  ownerName: 200,
  companyName: 200,
  companyPhone: 40,
  workItems: 8000,
};

const REQUIRED: (keyof ProjectRequestForm)[] = [
  "propertyReference",
  "projectTitle",
  "estimatedDuration",
  "ownerName",
  "ownerEmail",
  "companyName",
  "workItems",
];

export function validateProjectRequest(form: ProjectRequestForm): ProjectRequestErrors {
  const errors: ProjectRequestErrors = {};
  for (const key of REQUIRED) if (!form[key].trim()) errors[key] = "Campo obligatorio.";
  for (const [key, max] of Object.entries(LIMITS) as [keyof ProjectRequestForm, number][]) {
    if (!errors[key] && form[key].trim().length > max) errors[key] = `Máximo ${max} caracteres.`;
  }
  if (!errors.ownerEmail && !EMAIL.test(form.ownerEmail.trim()))
    errors.ownerEmail = "El correo no es válido.";
  if (form.architectEmail.trim() && !EMAIL.test(form.architectEmail.trim()))
    errors.architectEmail = "El correo no es válido.";
  return errors;
}

export function toProjectRequestInput(
  form: ProjectRequestForm,
): CreateContractorProjectRequestInput {
  // La API rechaza null en los textos opcionales: se omiten.
  const optional = (value: string) => value.trim() || undefined;
  return {
    propertyReference: form.propertyReference.trim(),
    projectTitle: form.projectTitle.trim(),
    projectType: form.projectType,
    ownerName: form.ownerName.trim(),
    ownerEmail: form.ownerEmail.trim(),
    architectEmail: optional(form.architectEmail),
    companyName: form.companyName.trim(),
    companyPhone: optional(form.companyPhone),
    workItems: form.workItems.trim(),
    estimatedDuration: form.estimatedDuration.trim(),
  };
}
