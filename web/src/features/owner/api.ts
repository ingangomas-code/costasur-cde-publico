import type { Project } from "@cde/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { metricsKeys } from "../metrics/api";
import { projectKeys } from "../projects/api";
import { propertyKeys } from "../properties/api";
import { toCreateInput, type NewProjectForm } from "./newProjectForm";

/*
 * Portal del propietario. Abrir un expediente son dos llamadas (como en el MVP): crear el
 * expediente (app.create_project) y registrar la carta de autorización (app.register_document).
 * Si la carta falla, el expediente ya existe: se informa y la carta se vuelve a cargar desde
 * su ficha, donde el propietario puede subirla mientras siga en autorización inicial.
 */

export interface OpenProjectResult {
  project: Project;
  /** Error al registrar la carta (el expediente sí se creó). */
  letterError: unknown;
}

export function useOpenProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      form,
      propertyName,
    }: {
      form: NewProjectForm;
      propertyName?: string;
    }): Promise<OpenProjectResult> => {
      const input = toCreateInput(form, propertyName);
      const { project } = await api.post<{ project: Project }>("/api/projects", { ...input });
      let letterError: unknown = null;
      if (form.letter) {
        const body = new FormData();
        body.set("category", "autorizacion");
        body.set("title", `Carta de autorización — ${project.title}`);
        body.set("visibleToOwner", "true");
        body.set("file", form.letter);
        try {
          await api.upload(`/api/projects/${project.id}/documents`, body);
        } catch (error) {
          letterError = error;
        }
      }
      return { project, letterError };
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: propertyKeys.all }),
        queryClient.invalidateQueries({ queryKey: projectKeys.all }),
        queryClient.invalidateQueries({ queryKey: metricsKeys.all }),
      ]),
  });
}
