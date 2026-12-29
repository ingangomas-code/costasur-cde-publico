import type { WorkflowStage } from "@cde/shared";
import { createContext, useContext } from "react";

/*
 * El mismo visor de tres columnas para todos los perfiles (ADR 0019): cada uno ve la fase y
 * actúa según su rol. Lo que cada quien puede cargar, marcar «no aplica» o añadir lo decide la
 * base (app.project_slots: can_upload, can_waive…); aquí solo se ajusta la presentación.
 */
export type WorkspaceAudience =
  /** Quien tramita (arquitecto, o contratista si el propietario lo nombró). */
  | "tramita"
  /** Revisión Técnica: dictamina y sella. */
  | "revision"
  /** Departamento de disciplina: da su dictamen sobre los planos de su especialidad. */
  | "disciplina"
  /** Control de Obras, Mensura y Seguridad: consultan y marcan en la inspección. */
  | "inspeccion"
  /** Contratista: los planos con que se construye. */
  | "contratista"
  /** Propietario: solo lectura, sin dictámenes ni comentarios internos. */
  | "propietario"
  /** Administración General: supervisa, no carga ni dictamina. */
  | "supervision";

/** Dictamen desde la columna derecha (Revisión Técnica y departamentos). */
export interface WorkspaceReview {
  /** Etapa con la que se dictamina ahora; null si en esta fase no le toca. */
  stage: WorkflowStage | null;
  /** Por qué no hay dictamen en esta fase. */
  noStageText: string;
  approvalEffect?: string;
  /** Departamento de disciplina (no Arquitectura). */
  disciplineReviewer?: boolean;
  /** Categorías que dictamina este revisor. */
  categories: readonly string[];
}

export interface WorkspaceMode {
  audience: WorkspaceAudience;
  /** Sin cargas, «no aplica» ni niveles aunque la base los permita (supervisión). */
  readOnly: boolean;
  /**
   * Llena los espacios (cargas, «no aplica», niveles): solo quien tramita. La base permite a
   * cualquier miembro cargar en «Archivos adicionales» (categorías otro y cad), pero el juego de
   * planos lo llena quien somete.
   */
  fillsSlots: boolean;
  /** Deshace un «no aplica»: quien tramita y Arquitectura (Revisión Técnica). */
  revokesWaivers: boolean;
  /**
   * Marca y comenta la versión vigente (0091): solo Costasur (Revisión Técnica, los departamentos
   * y Control de Obras). Nadie modifica el plano: cambia solo con una versión nueva.
   */
  canAnnotate: boolean;
  /** Responde los comentarios: quien tramita, el contratista y Costasur; el propietario no. */
  canReply: boolean;
  /**
   * Ve los comentarios de la revisión. El propietario no: ve los planos y su estado (decisión del
   * autor, 30/11/2026), para no entorpecer el trámite.
   */
  seesComments: boolean;
  /** Ve los dictámenes (internos de la revisión). */
  seesReviews: boolean;
  review?: WorkspaceReview;
}

export function workspaceMode(
  audience: WorkspaceAudience = "tramita",
  review?: WorkspaceReview,
): WorkspaceMode {
  return {
    audience,
    readOnly: audience === "supervision",
    fillsSlots: audience === "tramita" || audience === "contratista",
    revokesWaivers: audience === "tramita" || audience === "contratista" || audience === "revision",
    canAnnotate: audience === "revision" || audience === "disciplina" || audience === "inspeccion",
    canReply: audience !== "propietario" && audience !== "supervision",
    seesComments: audience !== "propietario",
    // Los dictámenes son internos de la revisión: ni el propietario ni el contratista los ven.
    seesReviews: audience !== "propietario" && audience !== "contratista",
    review,
  };
}

export const WorkspaceModeContext = createContext<WorkspaceMode>(workspaceMode());

export function useWorkspaceMode(): WorkspaceMode {
  return useContext(WorkspaceModeContext);
}

/** Etapa de espacios sobre la que se dictamina (una modificación revisa los planos técnicos). */
export function slotStageOfReview(stage: WorkflowStage | null): string | null {
  if (stage === "modificacion") return "planos_tecnicos";
  return stage === "anteproyecto" || stage === "planos_tecnicos" ? stage : null;
}

/** Tipos de trámite con espacios documentales; los demás conservan su vista de documentos. */
export const SLOT_PROJECT_TYPES = ["obra_nueva", "remodelacion", "anexo", "paneles_solares"];

export function usesSlots(projectType: string | null | undefined): boolean {
  return SLOT_PROJECT_TYPES.includes(projectType ?? "");
}
