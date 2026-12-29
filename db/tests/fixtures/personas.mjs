// Personas demo (db/seed/01_demo.sql) y datos fijos del seed 02, con sus UUID.
// La clave de cada persona es su rol: hay una persona por rol.

export const PERSONAS = {
  admin_general: "a0000000-0000-4000-8000-000000000001",
  gobernanza: "a0000000-0000-4000-8000-000000000002",
  propietario: "a0000000-0000-4000-8000-000000000003",
  arquitecto: "a0000000-0000-4000-8000-000000000004",
  contratista: "a0000000-0000-4000-8000-000000000005",
  revision_tecnica: "a0000000-0000-4000-8000-000000000006",
  control_obras: "a0000000-0000-4000-8000-000000000007",
  legal: "a0000000-0000-4000-8000-000000000008",
  electrica: "a0000000-0000-4000-8000-000000000009",
  hidrosanitaria: "a0000000-0000-4000-8000-00000000000a",
  paisajismo: "a0000000-0000-4000-8000-00000000000b",
  mensura: "a0000000-0000-4000-8000-00000000000c",
  seguridad: "a0000000-0000-4000-8000-00000000000d",
};

export const ROLES = Object.keys(PERSONAS);

/** Perfil en estado pending (alta pendiente para Gobernanza), sin acceso. */
export const PENDIENTE = "a0000000-0000-4000-8000-00000000000e";

export const EMAILS = {
  arquitecto: "architect.demo@costasur.com",
  contratista: "contractor.demo@costasur.com",
};

export const PROYECTOS = {
  /** CDE-DEMO-001: Villa Punta Aguila I #51 (demo), obra activa. */
  P1: "b0000000-0000-4000-8000-000000000001",
  /** CDE-DEMO-002: Villa Punta Aguila I #51 (demo), ampliación en planos técnicos. */
  P2: "b0000000-0000-4000-8000-000000000002",
};

export const DOCUMENTOS = {
  p1Arquitectonico: "c0000000-0000-4000-8000-000000000101",
  p1InformeInspeccion: "c0000000-0000-4000-8000-000000000105",
  p1Reporte: "c0000000-0000-4000-8000-000000000106",
  p1Archivado: "c0000000-0000-4000-8000-000000000107",
  p2Carta: "c0000000-0000-4000-8000-000000000201",
  p2Anteproyecto: "c0000000-0000-4000-8000-000000000202",
  p2Arquitectonico: "c0000000-0000-4000-8000-000000000203",
  p2Electrico: "c0000000-0000-4000-8000-000000000204",
  p2Hidrosanitario: "c0000000-0000-4000-8000-000000000205",
  p2Paisajismo: "c0000000-0000-4000-8000-000000000206",
};

export const VERSIONES = {
  p1Arquitectonico: "d0000000-0000-4000-8000-000000010101",
  p1InformeInspeccion: "d0000000-0000-4000-8000-000000010501",
  p2Carta: "d0000000-0000-4000-8000-000000020101",
  p2AnteproyectoV1: "d0000000-0000-4000-8000-000000020201",
  p2AnteproyectoV2: "d0000000-0000-4000-8000-000000020202",
  p2Arquitectonico: "d0000000-0000-4000-8000-000000020301",
  p2Electrico: "d0000000-0000-4000-8000-000000020401",
  p2Hidrosanitario: "d0000000-0000-4000-8000-000000020501",
  p2Paisajismo: "d0000000-0000-4000-8000-000000020601",
};

export const ANOTACIONES = {
  p2InternaRevision: "e0000000-0000-4000-8000-000000000201",
  p2Publicada: "e0000000-0000-4000-8000-000000000202",
};
