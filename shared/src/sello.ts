/*
 * Juego ejecutivo sellado con QR (R2.5, migración 0063).
 * El texto y el dibujo del sello son los mismos en el PDF (API) y en la página pública (web).
 */

export const SEAL_TEXT = {
  organization: "Costasur Casa de Campo",
  department: "Dpto. Planificación y Diseño",
  title: "PLANOS APROBADOS",
  noteTitle: "Nota Importante:",
  note:
    "Toda la información plasmada en este proyecto deberá garantizar el cumplimiento a su " +
    "totalidad con los Convenios Protectores de Diseño de Costasur. Solo se admitirán " +
    "excepciones cuando estas hayan sido previamente aprobadas y señaladas por Costasur en " +
    "cada plano. Costasur se reserva el derecho de requerir ajustes o modificaciones en la " +
    "construcción a fin de asegurar la conformidad con los planos aprobados.",
  /** Hasta que Costasur autorice el sello digital, todo sello lleva esta marca. */
  simulation: "SIMULACIÓN · NO VÁLIDO",
} as const;

/**
 * Logotipo del sello, redibujado en trazos sobre una caja de 100 × 100 (coordenadas SVG, y hacia
 * abajo): el sol, la ola con la cabeza del ave y dos olas más. Es una aproximación vectorial de la
 * imagen de referencia del autor.
 */
export const SEAL_LOGO = {
  sun: "M 6.6 62 A 45 45 0 1 1 93.4 62",
  crest:
    "M 4 72 C 18 64 30 50 44 44 C 54 39 64 38 70 42 C 74 45 70 48 64 47 C 56 46 48 52 46 60 " +
    "C 58 54 78 56 96 64",
  eye: { cx: 62, cy: 43.5, r: 1.8 },
  waves: [
    "M 4 82 C 20 72 36 80 52 74 C 66 69 80 70 96 76",
    "M 4 92 C 20 82 36 90 52 84 C 66 79 80 80 96 86",
  ],
} as const;

/** Color del sello (rojo Costasur de la imagen de referencia). */
export const SEAL_RGB = [0.75, 0.23, 0.19] as const;

export interface SealLicense {
  license_type: string;
  license_number: string;
  status: "issued" | "suspended" | "expired" | "revoked";
  expires_at: string | null;
}

/** GET /api/verificar/:token — pública, sin datos personales. */
export interface SealVerification {
  project_code: string;
  property_code: string;
  sector: string | null;
  project_type: string;
  phase: string;
  document_title: string;
  category: string;
  version_number: number;
  checksum_sha256: string;
  sealed_at: string;
  /** false: el plano fue sustituido por otra versión (o archivado). */
  is_current: boolean;
  current_version_number: number | null;
  license: SealLicense | null;
}
