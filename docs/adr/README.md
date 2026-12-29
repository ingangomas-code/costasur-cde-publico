# Registro de decisiones de arquitectura (ADR)

Una decisión por archivo: contexto, decisión, consecuencias y alternativas descartadas. Una ADR aceptada no se reescribe: si la decisión cambia, se añade otra que la sustituye y se marca la anterior como «Sustituida por NNNN».

| ADR                                               | Decisión                                                                              | Estado             |
| ------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------ |
| [0001](0001-postgres-rls-gates-en-bd.md)          | Postgres 17 con RLS y gates del workflow en la base de datos                          | Aceptada           |
| [0002](0002-modo-persona-adaptador-identidad.md)  | Modo persona sin contraseña detrás de un adaptador de identidad                       | Aceptada           |
| [0003](0003-adaptador-almacenamiento.md)          | Documentos en disco detrás de un adaptador de almacenamiento                          | Aceptada           |
| [0004](0004-conservar-frontend-mvp.md)            | Conservar el frontend del MVP (rutas, navegación y pantallas)                         | Aceptada           |
| [0005](0005-monorepo.md)                          | Monorepo con workspaces de npm: `web`, `api`, `shared` y `db`                         | Aceptada           |
| [0006](0006-verificacion-por-herramientas.md)     | Verificación por herramientas open source, no por revisión manual                     | Aceptada           |
| [0007](0007-endurecimiento-api.md)                | Cabeceras de seguridad, CSP única y límites de tasa en la API                         | Aceptada           |
| [0008](0008-base-conocimiento-normativa.md)       | Base de conocimiento normativa (esquema `kb`) para los agentes                        | Aceptada           |
| [0009](0009-tramites-tenencia-tramitador.md)      | Tipos de trámite con vía derivada, tenencia del activo y tramitador                   | Aceptada           |
| [0010](0010-cde-de-revision-e-inspeccion.md)      | El CDE es de revisión e inspección: supervisión de departamentos, sin avance de obra  | Aceptada           |
| [0011](0011-multas-como-referencia.md)            | Multas y tasas como referencia: el CDE calcula y registra, no cobra                   | Aceptada           |
| [0012](0012-privacidad-administracion-general.md) | Administración General no ve datos personales de los propietarios                     | Aceptada           |
| [0013](0013-asistentes-ia.md)                     | Asistentes de IA: explican y preparan, no deciden ni someten                          | Aceptada           |
| [0014](0014-visor-planos-modelos.md)              | Visor de planos DWG/DXF y de modelos IFC (conversión libre en el servidor)            | Aceptada           |
| [0015](0015-takeoff-de-planos-futuro.md)          | Takeoff de planos y superposición con lo aprobado (etapa 1 obligatoria en la entrega) | Aceptada (etapa 1) |
| [0016](0016-sello-unico-arquitectura.md)          | Solo Arquitectura y Diseño sella los planos; las disciplinas dan dictamen             | Aceptada           |
| [0017](0017-solicitudes-y-certificado.md)         | Un expediente abierto por propiedad, «Solicitudes» y Certificado de Terminación       | Aceptada           |
| [0018](0018-solar-y-autorizacion-al-abrir.md)     | Solar solo con obra nueva o limpieza; abrir el proyecto ya es la autorización         | Aceptada           |
| [0019](0019-espacios-documentales.md)             | Espacios documentales: cargas por espacio; se sella el PDF y el DWG es para cruce     | Aceptada           |
| [0020](0020-estilo-variante-c-cristal.md)         | Estilo de interfaz: variante C con acabado Cristal opcional                           | Aceptada           |
| [0021](0021-comentarios-bajo-el-plano.md)         | Comentarios bajo el plano: solo Costasur marca; arquitecto y contratista responden    | Aceptada           |
| [0022](0022-tipografia-geist.md)                  | Tipografía Geist en toda la interfaz                                                  | Aceptada           |
| [0023](0023-acabado-pulido.md)                    | Acabado pulido: hoja de trabajo, visor primero e indicadores por prioridad            | Propuesta          |
