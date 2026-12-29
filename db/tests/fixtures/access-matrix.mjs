// =============================================================================
// MATRIZ DE ACCESO — especificación de quién ve y quién escribe qué.
//
// Es la referencia que revisa el autor. db/tests/access.matrix.test.mjs la comprueba
// contra la BD real conectándose como cde_app (RLS activo) con cada persona demo.
//
// Cómo leerla, tabla por tabla:
//   select  → para cada una de las 13 personas, QUÉ FILAS del seed ve.
//   insert  → casos de alta directa en la tabla y QUIÉN puede hacerla.
//   update  → casos de modificación directa y QUIÉN puede hacerla.
//   NADIE   → la API no puede escribir en la tabla: solo las funciones app.* (gates)
//             o los triggers escriben en ella.
// Nadie puede borrar en ninguna tabla (se archiva, nunca se borra).
//
// Fuentes: reglas de dominio y PRD del MVP §7 y §7.1: el propietario solo ve
// sus activos y lo autorizado; no ve revisiones internas, incidencias, inspecciones,
// solicitudes del contratista ni la bitácora interna; tampoco métricas globales.
//
// Expedientes del seed:
//   CDE-DEMO-001  Villa Punta Aguila I #51 (demo), obra activa (con contratista, Mensura y Seguridad).
//   CDE-DEMO-002  Villa Punta Aguila I #51 (demo), ampliación en planos técnicos (sin contratista).
//   DEMO-HIST-*   cuatro historiales archivados, sin miembros.
// =============================================================================
import { PENDIENTE, PERSONAS, PROYECTOS, VERSIONES } from "./personas.mjs";

const {
  admin_general: ADMIN,
  gobernanza: GOBERNANZA,
  propietario: PROPIETARIO,
  arquitecto: ARQUITECTO,
  contratista: CONTRATISTA,
  revision_tecnica: REVISION_TECNICA,
  control_obras: CONTROL_OBRAS,
  legal: LEGAL,
  electrica: ELECTRICA,
  hidrosanitaria: HIDROSANITARIA,
  paisajismo: PAISAJISMO,
  mensura: MENSURA,
  seguridad: SEGURIDAD,
} = Object.fromEntries(Object.keys(PERSONAS).map((role) => [role, role]));

// --- Grupos de personas ----------------------------------------------------------

export const TODAS_LAS_PERSONAS = Object.keys(PERSONAS);

/** Miembros con acceso interno a los dos expedientes activos. */
const INTERNOS_P1_P2 = [
  ARQUITECTO,
  REVISION_TECNICA,
  CONTROL_OBRAS,
  LEGAL,
  ELECTRICA,
  HIDROSANITARIA,
  PAISAJISMO,
];
/** Miembros internos solo de la obra activa (CDE-DEMO-001). */
const INTERNOS_SOLO_P1 = [CONTRATISTA, MENSURA, SEGURIDAD];
/** Departamentos de apoyo que solo están en la obra activa (acceso documental completo). */
const APOYO_SOLO_P1 = [MENSURA, SEGURIDAD];
const GOBIERNAN = [ADMIN, GOBERNANZA];
/** Leen todo el inventario de activos (app.can_read_inventory; Mensura y Legal desde 0051). */
const INVENTARIO = [ADMIN, GOBERNANZA, CONTROL_OBRAS, MENSURA, LEGAL];
const sin = (personas, ...fuera) => personas.filter((p) => !fuera.includes(p));

// --- Alcances de lectura (qué filas ve) ------------------------------------------
// `sql` es un predicado sobre la fila `t`, evaluado sin RLS para calcular lo esperado.
// {proyecto} = expediente de la fila (columna `proyecto` de cada tabla); {yo} = persona.

const alcance = (label, sql) => ({ label, sql });
const literal = (value) => `'${String(value).replaceAll("'", "''")}'`;

export const TODAS = alcance("todas las filas", "true");
export const NINGUNA = alcance("ninguna fila", "false");
const P1 = "CDE-DEMO-001";
const P2 = "CDE-DEMO-002";

const deExpedientes = (...codes) =>
  alcance(
    `las de ${codes.join(" y ")}`,
    `{proyecto} in (select id from public.projects where project_code in (${codes
      .map(literal)
      .join(", ")}))`,
  );
const propias = (column) => alcance(`solo las suyas (${column})`, `t.${column} = {yo}`);
const y = (...partes) =>
  alcance(partes.map((p) => p.label).join(", "), partes.map((p) => `(${p.sql})`).join(" and "));
const marcadas = (column, label) => alcance(label, `t.${column}`);
const conClave = (column, ...values) =>
  alcance(values.join(", "), `t.${column} in (${values.map(literal).join(", ")})`);

const VISIBLE_PROPIETARIO = marcadas(
  "visible_to_owner",
  "solo las marcadas visibles al propietario",
);
const DE_DOCUMENTO_VISIBLE = alcance(
  "de documentos visibles al propietario",
  "exists (select 1 from public.documents d where d.id = {documento} and d.visible_to_owner)",
);
// [0011] Documentos del contratista: lo que él sube y lo publicado, salvo informes de inspección.
const docDelContratista = (doc) =>
  `(d.id = ${doc} and (d.created_by = {yo}
     or (d.cde_state = 'published' and d.category <> 'inspeccion')))`;
const DOCUMENTO_DEL_CONTRATISTA = alcance(
  "solo los publicados (sin informes de inspección) y los que él sube [0011]",
  `exists (select 1 from public.documents d where ${docDelContratista("t.id")})`,
);
// [0011] Versión vigente y publicada de un documento (lo único que ve el propietario).
const vigentePublicada = (version) =>
  `exists (select 1 from public.document_versions v join public.documents d on d.id = v.document_id
     where v.id = ${version} and v.cde_state = 'published' and d.current_version_id = v.id)`;
const VERSION_DEL_PROPIETARIO = alcance(
  "solo la versión vigente publicada [0011]",
  vigentePublicada("t.id"),
);
// [0011] Versiones que ve el contratista: todas las de sus documentos; de los demás
// documentos publicados (no inspección), solo la vigente publicada.
const versionDelContratista = (version) =>
  `exists (select 1 from public.document_versions v join public.documents d on d.id = v.document_id
     where v.id = ${version} and ${docDelContratista("v.document_id")}
       and (d.created_by = {yo} or (v.cde_state = 'published' and d.current_version_id = v.id)))`;
const VERSION_DEL_CONTRATISTA = alcance(
  "todas las de sus documentos y la vigente publicada de los demás publicados [0011]",
  versionDelContratista("t.id"),
);
const COMPARTEN_EXPEDIENTE = alcance(
  "la suya y las de quienes comparten un expediente activo con él",
  `t.id = {yo} or exists (
     select 1 from public.project_members mine
     join public.project_members theirs on theirs.project_id = mine.project_id
     where mine.user_id = {yo} and mine.status = 'active'
       and theirs.user_id = t.id and theirs.status = 'active')`,
);

/** Construye el objeto select: `para([personas], alcance)` por cada grupo. */
const para = (personas, alcanceDeLectura) =>
  Object.fromEntries(personas.map((persona) => [persona, alcanceDeLectura]));

// --- Escritura ----------------------------------------------------------------------

/** La tabla no admite escritura directa de la API (sin privilegio). */
export const NADIE = Object.freeze({ nadie: true });

// =============================================================================
// La matriz
// =============================================================================

export const ACCESS_MATRIX = {
  departments: {
    que: "Catálogo de departamentos (dato de referencia, lo mantienen las migraciones)",
    etiqueta: "t.slug",
    select: para(TODAS_LAS_PERSONAS, TODAS),
    insert: NADIE,
    update: NADIE,
  },

  profiles: {
    que: "Perfiles de usuario",
    etiqueta: "t.email",
    select: {
      ...para(GOBIERNAN, TODAS),
      ...para(sin(TODAS_LAS_PERSONAS, ...GOBIERNAN), COMPARTEN_EXPEDIENTE),
    },
    insert: NADIE,
    update: [
      {
        caso: "Cambiar su propio teléfono",
        set: { phone: "+1 809 555 0000" },
        donde: "id = {yo}",
        permitido: TODAS_LAS_PERSONAS,
      },
      {
        caso: "Cambiar el nombre visible de otra persona (el propietario)",
        set: { display_name: "Nombre cambiado" },
        donde: `id = ${literal(PERSONAS.propietario)}`,
        permitido: [...GOBIERNAN, PROPIETARIO], // y el propio afectado: es su perfil
      },
      {
        caso: "Suspender al contratista",
        set: { status: "suspended" },
        donde: `id = ${literal(PERSONAS.contratista)}`,
        permitido: GOBIERNAN,
      },
      {
        // 0010: solo un administrador toca a otro administrador. 0032: nunca se suspende al
        // último activo. En el seed hay un único administrador, así que nadie puede.
        caso: "Suspender al último Administrador General: nadie [0010 + 0032]",
        set: { status: "suspended" },
        donde: `id = ${literal(PERSONAS.admin_general)}`,
        permitido: [],
        errorEsperado: "CDE01",
      },
      {
        caso: "Activar el alta pendiente",
        set: { status: "active" },
        donde: `id = ${literal(PENDIENTE)}`,
        permitido: GOBIERNAN,
      },
    ],
  },

  user_roles: {
    que: "Roles de cada usuario",
    etiqueta: "t.role_key || ':' || t.user_id",
    select: {
      ...para(GOBIERNAN, TODAS),
      ...para(sin(TODAS_LAS_PERSONAS, ...GOBIERNAN), propias("user_id")),
    },
    insert: [
      {
        caso: "Dar el rol legal al alta pendiente",
        fila: {
          user_id: PENDIENTE,
          role_key: "legal",
        },
        permitido: GOBIERNAN,
      },
      {
        caso: "Dar el rol admin_general a Gobernanza (solo el administrador) [0010]",
        fila: { user_id: PERSONAS.gobernanza, role_key: "admin_general" },
        permitido: [ADMIN],
      },
    ],
    update: [
      {
        caso: "Desactivar el rol del contratista",
        set: { is_active: false },
        donde: `user_id = ${literal(PERSONAS.contratista)}`,
        permitido: GOBIERNAN,
      },
      {
        caso: "Desactivar el rol del último Administrador General: nadie [0010 + 0032]",
        set: { is_active: false },
        donde: `role_key = 'admin_general'`,
        permitido: [],
        errorEsperado: "CDE01",
      },
    ],
  },

  properties: {
    que: "Activos (lotes, villas): entidad permanente",
    etiqueta: "t.property_code",
    select: {
      ...para(INVENTARIO, TODAS), // inventario institucional
      // Villas 001, 004 y 005 y solares 006 y 008 del seed.
      ...para([PROPIETARIO], propias("owner_user_id")),
      // Cada expediente activo está en su villa: CDE-DEMO-001 en la 001 y CDE-DEMO-002 en la 004.
      ...para(
        INTERNOS_P1_P2.filter((p) => !INVENTARIO.includes(p)),
        {
          ...conClave("property_code", "DEMO-VILLA-001", "DEMO-VILLA-004"),
          label: "solo los activos de sus expedientes (DEMO-VILLA-001 y DEMO-VILLA-004)",
        },
      ),
      ...para(
        INTERNOS_SOLO_P1.filter((p) => !INVENTARIO.includes(p)),
        {
          ...conClave("property_code", "DEMO-VILLA-001"),
          label: "solo el activo de su expediente (DEMO-VILLA-001)",
        },
      ),
    },
    insert: [
      {
        caso: "Alta de un activo nuevo en el inventario",
        fila: {
          property_code: "DEMO-LOTE-099",
          property_type: "solar",
          name: "Lote de prueba",
        },
        permitido: GOBIERNAN,
      },
    ],
    update: [
      {
        caso: "Corregir el sector de un lote (queda en el historial)",
        set: { sector: "Expansión Norte II" },
        donde: "property_code = 'DEMO-LOTE-007'",
        permitido: GOBIERNAN,
      },
      {
        caso: "El propietario cambia el nombre de su propia villa",
        set: { name: "Mi villa" },
        donde: "property_code = 'DEMO-VILLA-001'",
        permitido: GOBIERNAN,
      },
    ],
  },

  property_events: {
    que: "Historial permanente del activo (lo escribe un trigger, solo anexar)",
    etiqueta: "t.event_type",
    select: {
      ...para(INVENTARIO, TODAS),
      ...para(sin(TODAS_LAS_PERSONAS, ...INVENTARIO), NINGUNA),
    },
    insert: NADIE,
    update: NADIE,
  },

  projects: {
    que: "Expedientes (procesos temporales sobre un activo)",
    proyecto: "t.id",
    etiqueta: "t.project_code",
    select: {
      ...para(GOBIERNAN, TODAS), // incluye los historiales archivados
      ...para([PROPIETARIO, ...INTERNOS_P1_P2], deExpedientes(P1, P2)),
      ...para(INTERNOS_SOLO_P1, deExpedientes(P1)),
    },
    insert: NADIE, // app.create_project
    update: NADIE, // app.submit_workflow_review, app.set_project_status...
  },

  project_members: {
    que: "Membresías de expediente (se revocan, no se borran)",
    proyecto: "t.project_id",
    etiqueta: "t.membership_role || ':' || t.user_id",
    select: {
      ...para(GOBIERNAN, TODAS),
      ...para([PROPIETARIO, ...INTERNOS_P1_P2], deExpedientes(P1, P2)),
      ...para(INTERNOS_SOLO_P1, deExpedientes(P1)),
    },
    insert: [
      {
        caso: "Añadir a Mensura como revisor de CDE-DEMO-002",
        fila: {
          project_id: PROYECTOS.P2,
          user_id: PERSONAS.mensura,
          membership_role: "revisor",
          status: "active",
        },
        permitido: GOBIERNAN,
      },
    ],
    update: [
      {
        caso: "Revocar la membresía del contratista en CDE-DEMO-001",
        set: { status: "revoked" },
        donde: `user_id = ${literal(PERSONAS.contratista)} and project_id = ${literal(PROYECTOS.P1)}`,
        permitido: GOBIERNAN,
      },
    ],
  },

  documents: {
    que: "Documentos de expediente",
    proyecto: "t.project_id",
    etiqueta: "t.title",
    select: {
      ...para([ADMIN], TODAS),
      ...para([GOBERNANZA], NINGUNA), // gestiona personas, no expedientes
      ...para([PROPIETARIO], y(deExpedientes(P1, P2), VISIBLE_PROPIETARIO)),
      ...para(INTERNOS_P1_P2, deExpedientes(P1, P2)),
      ...para([CONTRATISTA], y(deExpedientes(P1), DOCUMENTO_DEL_CONTRATISTA)),
      ...para(APOYO_SOLO_P1, deExpedientes(P1)),
    },
    insert: NADIE, // app.register_document
    update: NADIE,
  },

  document_versions: {
    que: "Versiones de documento (v1, v2…) con su archivo",
    proyecto: "(select d.project_id from public.documents d where d.id = t.document_id)",
    documento: "t.document_id",
    etiqueta: "t.original_filename",
    select: {
      ...para([ADMIN], TODAS),
      ...para([GOBERNANZA], NINGUNA),
      ...para(
        [PROPIETARIO],
        y(deExpedientes(P1, P2), DE_DOCUMENTO_VISIBLE, VERSION_DEL_PROPIETARIO),
      ),
      ...para(INTERNOS_P1_P2, deExpedientes(P1, P2)),
      ...para([CONTRATISTA], y(deExpedientes(P1), VERSION_DEL_CONTRATISTA)),
      ...para(APOYO_SOLO_P1, deExpedientes(P1)),
    },
    insert: NADIE, // app.register_document, app.add_document_version
    update: NADIE, // app.submit_document_version, app.submit_workflow_review
  },

  document_annotations: {
    que: "Anotaciones por versión y página",
    proyecto: `(select d.project_id from public.document_versions v
                join public.documents d on d.id = v.document_id where v.id = t.document_version_id)`,
    documento:
      "(select v.document_id from public.document_versions v where v.id = t.document_version_id)",
    etiqueta: "t.content",
    select: {
      ...para([ADMIN], TODAS),
      ...para([GOBERNANZA], NINGUNA),
      ...para(
        [PROPIETARIO],
        y(
          deExpedientes(P1, P2),
          DE_DOCUMENTO_VISIBLE,
          alcance(
            "de la versión vigente publicada [0011]",
            vigentePublicada("t.document_version_id"),
          ),
          alcance("solo las publicadas", "t.visibility = 'published'"),
        ),
      ),
      ...para(INTERNOS_P1_P2, deExpedientes(P1, P2)),
      ...para(
        [CONTRATISTA],
        y(
          deExpedientes(P1),
          alcance(
            "de versiones que puede ver [0011]",
            versionDelContratista("t.document_version_id"),
          ),
          alcance(
            "publicadas, de miembros o suyas [0011]",
            "t.visibility in ('published', 'project_members') or t.author_id = {yo}",
          ),
        ),
      ),
      ...para(APOYO_SOLO_P1, deExpedientes(P1)),
    },
    insert: [
      {
        caso: "Anotar la v2 del anteproyecto de CDE-DEMO-002",
        fila: {
          document_version_id: VERSIONES.p2AnteproyectoV2,
          author_id: "{yo}",
          annotation_type: "comment",
          content: "Nota de prueba",
        },
        // [0091] Solo Costasur marca y comenta: ni el arquitecto ni el contratista.
        permitido: [ADMIN, ...sin(INTERNOS_P1_P2, ARQUITECTO)],
      },
      {
        caso: "Anotar el plano arquitectónico de la obra activa (CDE-DEMO-001)",
        fila: {
          document_version_id: VERSIONES.p1Arquitectonico,
          author_id: "{yo}",
          annotation_type: "comment",
          content: "Nota de prueba",
        },
        permitido: [ADMIN, ...sin(INTERNOS_P1_P2, ARQUITECTO), ...APOYO_SOLO_P1],
      },
      {
        caso: "Anotar en nombre de otra persona (Revisión Técnica)",
        fila: {
          document_version_id: VERSIONES.p2AnteproyectoV2,
          author_id: PERSONAS.revision_tecnica,
          annotation_type: "comment",
          content: "Suplantación",
        },
        permitido: [REVISION_TECNICA],
      },
    ],
    update: [
      {
        caso: "Resolver la anotación interna de Revisión Técnica (solo su autor o el administrador)",
        set: { status: "resolved" },
        donde: "id = 'e0000000-0000-4000-8000-000000000201'",
        permitido: [ADMIN, REVISION_TECNICA],
      },
    ],
  },

  document_annotation_replies: {
    que: "Respuestas a los comentarios de planos y documentos [0091]",
    proyecto: "(select app.project_of_annotation(t.annotation_id))",
    etiqueta: "t.content",
    // El seed no trae respuestas: se leen con su comentario (db/tests/comentarios.test.mjs).
    select: para(TODAS_LAS_PERSONAS, NINGUNA),
    insert: [
      {
        caso: "Responder la nota publicada del anteproyecto de CDE-DEMO-002 (no el propietario)",
        fila: {
          annotation_id: "e0000000-0000-4000-8000-000000000202",
          author_id: "{yo}",
          content: "Respuesta de prueba",
        },
        permitido: [ADMIN, ...INTERNOS_P1_P2],
      },
      {
        caso: "Responder la marca interna del informe de inspección (quien la ve)",
        fila: {
          annotation_id: "e0000000-0000-4000-8000-000000000105",
          author_id: "{yo}",
          content: "Respuesta de prueba",
        },
        permitido: [ADMIN, ...INTERNOS_P1_P2, ...APOYO_SOLO_P1],
      },
      {
        caso: "Responder en nombre de otra persona (Arquitecto)",
        fila: {
          annotation_id: "e0000000-0000-4000-8000-000000000202",
          author_id: PERSONAS.arquitecto,
          content: "Suplantación",
        },
        permitido: [ARQUITECTO],
      },
    ],
    update: NADIE,
  },

  reviews: {
    que: "Revisiones documentales internas entre departamentos",
    proyecto: "t.project_id",
    etiqueta: "t.workflow_stage || ':' || t.decision",
    select: {
      ...para([ADMIN], TODAS),
      ...para([GOBERNANZA, PROPIETARIO], NINGUNA), // PRD 7.1
      ...para(INTERNOS_P1_P2, deExpedientes(P1, P2)),
      ...para(INTERNOS_SOLO_P1, deExpedientes(P1)),
    },
    insert: NADIE, // app.submit_workflow_review
    update: NADIE,
  },

  workflow_events: {
    que: "Eventos del expediente (solo anexar)",
    proyecto: "t.project_id",
    etiqueta: "t.event_type",
    select: {
      ...para([ADMIN], TODAS),
      ...para([GOBERNANZA], NINGUNA),
      ...para([PROPIETARIO], y(deExpedientes(P1, P2), VISIBLE_PROPIETARIO)),
      ...para(INTERNOS_P1_P2, deExpedientes(P1, P2)),
      ...para(INTERNOS_SOLO_P1, deExpedientes(P1)),
    },
    insert: NADIE, // lo escriben las funciones y triggers
    update: NADIE,
  },

  contractor_requests: {
    que: "Solicitudes del contratista (inicio de obra, inspecciones…)",
    proyecto: "t.project_id",
    etiqueta: "t.request_type",
    select: {
      ...para([ADMIN], TODAS),
      ...para([GOBERNANZA, PROPIETARIO], NINGUNA), // PRD 7.1
      ...para(INTERNOS_P1_P2, deExpedientes(P1, P2)),
      ...para(INTERNOS_SOLO_P1, deExpedientes(P1)),
    },
    insert: NADIE, // app.create_contractor_request
    update: NADIE, // app.resolve_contractor_request
  },

  inspections: {
    que: "Inspecciones de obra (informes confidenciales)",
    proyecto: "t.project_id",
    etiqueta: "t.inspection_type || ':' || t.status",
    select: {
      ...para([ADMIN], TODAS),
      ...para([GOBERNANZA, PROPIETARIO], NINGUNA), // PRD 7.1
      ...para(INTERNOS_P1_P2, deExpedientes(P1, P2)),
      ...para(INTERNOS_SOLO_P1, deExpedientes(P1)),
    },
    insert: [
      {
        caso: "Registrar una inspección en la obra activa",
        fila: { project_id: PROYECTOS.P1, inspection_type: "control_obras", status: "requested" },
        permitido: [ADMIN, CONTROL_OBRAS],
      },
    ],
    update: [
      {
        caso: "Anotar hallazgos en la inspección del seed",
        set: { findings: "Hallazgo de prueba" },
        donde: "id = 'f0000000-0000-4000-8000-000000000101'",
        permitido: [ADMIN, CONTROL_OBRAS],
      },
    ],
  },

  logbook_entries: {
    que: "Bitácora física de obra (avance físico, nunca financiero)",
    proyecto: "t.project_id",
    etiqueta: "t.title",
    select: {
      ...para([ADMIN], TODAS),
      ...para([GOBERNANZA, PROPIETARIO], NINGUNA),
      ...para(INTERNOS_P1_P2, deExpedientes(P1, P2)),
      ...para(INTERNOS_SOLO_P1, deExpedientes(P1)),
    },
    insert: [
      {
        caso: "Entrada propia en la bitácora de la obra activa",
        fila: {
          project_id: PROYECTOS.P1,
          author_id: "{yo}",
          title: "Prueba",
          description: "Prueba",
        },
        permitido: [ADMIN, CONTRATISTA, CONTROL_OBRAS],
      },
      {
        caso: "Entrada en CDE-DEMO-002, que no está en obra activa",
        fila: {
          project_id: PROYECTOS.P2,
          author_id: "{yo}",
          title: "Prueba",
          description: "Prueba",
        },
        permitido: [],
      },
      {
        caso: "Entrada firmada por otra persona (el contratista)",
        fila: {
          project_id: PROYECTOS.P1,
          author_id: PERSONAS.contratista,
          title: "Prueba",
          description: "Prueba",
        },
        permitido: [CONTRATISTA],
      },
    ],
    update: NADIE, // la bitácora no se reescribe
  },

  incidents: {
    que: "Incidencias de obra (internas)",
    proyecto: "t.project_id",
    etiqueta: "t.title",
    select: {
      ...para([ADMIN], TODAS),
      ...para([GOBERNANZA, PROPIETARIO], NINGUNA), // PRD 7.1
      ...para(INTERNOS_P1_P2, deExpedientes(P1, P2)),
      ...para(INTERNOS_SOLO_P1, deExpedientes(P1)),
    },
    insert: [
      {
        caso: "Reportar una incidencia propia en la obra activa",
        fila: {
          project_id: PROYECTOS.P1,
          reporter_id: "{yo}",
          title: "Prueba",
          description: "Prueba",
        },
        permitido: [ADMIN, ...INTERNOS_P1_P2, ...INTERNOS_SOLO_P1],
      },
    ],
    update: [
      {
        caso: "Resolver la incidencia del seed",
        set: { status: "resolved", resolution: "Resuelta" },
        donde: "title = 'Revisión de drenaje pendiente'",
        permitido: [ADMIN, CONTROL_OBRAS],
      },
    ],
  },

  licenses: {
    que: "Licencias (el propietario las ve: son estados autorizados)",
    proyecto: "t.project_id",
    etiqueta: "t.license_number",
    select: {
      ...para([ADMIN], TODAS),
      ...para([GOBERNANZA], NINGUNA),
      ...para([PROPIETARIO, ...INTERNOS_P1_P2], deExpedientes(P1, P2)),
      ...para(INTERNOS_SOLO_P1, deExpedientes(P1)),
    },
    insert: [
      {
        caso: "Emitir una licencia en la obra activa",
        fila: {
          project_id: PROYECTOS.P1,
          license_type: "construccion",
          license_number: "LIC-PRUEBA-1",
        },
        permitido: [ADMIN, CONTROL_OBRAS],
      },
    ],
    update: [
      {
        caso: "Suspender la licencia del seed",
        set: { status: "suspended" },
        donde: "license_number = 'COSTASUR-LIC-0001'",
        permitido: [ADMIN, CONTROL_OBRAS],
      },
    ],
  },

  notifications: {
    que: "Notificaciones (las genera la BD; cada uno ve las suyas)",
    proyecto: "t.project_id",
    etiqueta: "t.title",
    select: para(TODAS_LAS_PERSONAS, propias("user_id")),
    insert: NADIE,
    update: [
      {
        caso: "Marcar como leídas las notificaciones del propietario",
        set: { read_at: "2026-11-01T00:00:00Z" },
        donde: `user_id = ${literal(PERSONAS.propietario)}`,
        permitido: [PROPIETARIO],
      },
    ],
  },

  audit_events: {
    que: "Auditoría de gobernanza (solo anexar)",
    etiqueta: "t.action || ':' || t.entity_type",
    select: {
      ...para(GOBIERNAN, TODAS),
      ...para(sin(TODAS_LAS_PERSONAS, ...GOBIERNAN), NINGUNA),
    },
    insert: NADIE,
    update: NADIE,
  },

  schema_migrations: {
    que: "Control interno de migraciones: la API no tiene acceso [0010]",
    sinAcceso: true,
  },
};
