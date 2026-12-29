import { z } from "zod";

/** Esquemas de entrada reutilizables por los modulos de rutas. */

export const idParams = z.object({ id: z.uuid() });

/** Texto obligatorio: recorta espacios y exige contenido. */
export const requiredText = (max = 500) => z.string().trim().min(1).max(max);

/** Texto opcional: vacio se trata como ausente. */
export const optionalText = (max = 2000) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value ? value : undefined));

export const isoDate = z.iso.date();
export const isoDateTime = z.iso.datetime({ offset: true });

/** Exige que un PATCH traiga al menos un campo. */
export const nonEmptyPatch = <T extends z.ZodObject>(schema: T) =>
  schema.refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: "Indica al menos un campo a modificar",
  });
