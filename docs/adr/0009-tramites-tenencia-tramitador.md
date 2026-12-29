# ADR 0009 — Tipos de trámite, tenencia del activo y tramitador

- **Estado:** aceptada (R1 del plan de reorientación, 21/11/2026)
- **Ámbito:** migraciones 0051 (tenencia y terreno), 0052 (tipos de trámite y categorías) y 0053 (tramitador y versión de la normativa); `shared/src/domain.ts`; pantallas del propietario y del arquitecto

## Contexto

El MVP usaba tipos de proyecto propios (`ampliacion`, `renovacion`, `area_anexa`, `otro`) y tipos de activo (`terreno`, `villa`, `vivienda`) que no coinciden con la normativa real. El Registro de Obra 01.05 distingue construcción, remodelación o anexos, demolición, mantenimiento, paisajismo y paneles solares. El Formulario 01.01 distingue punto de villa, solar, apartamento y townhouse, y el Manual 2026 habla del cambio de estatus de solar a villa. Costasur quiere eliminar el término «obra menor». El autor pidió una sola vía de entrada, sin rutas paralelas, y aclaró que el tramitador es quien somete: el arquitecto, el contratista o el propio propietario.

## Decisión

- **Tenencia** (`property_type`): `solar`, `punto_de_villa`, `apartamento`, `townhouse`. **Estatus** aparte (`build_status`): `solar` → `villa`, con el cambio en el historial del activo (`status_change`) y un motivo obligatorio. Solo Control de Obras o Gobernanza lo confirman: el CDE lo propone, no lo decide.
- **Datos del terreno** en el activo, enlazados al sector normativo (`kb.sector_rules`). Los retiros efectivos se calculan en la BD (`app.property_setbacks`) con el factor de solares unidos. Mensura y Legal los mantienen y, por eso, leen todo el inventario.
- **Tipos de trámite** (`project_type`): los siete del Registro 01.05. Cada uno define una **vía** derivada (`procedure_track`, columna generada) que fija qué fases recorre tras la autorización del propietario: `mayor` (anteproyecto → planos técnicos → inicio), `paneles` (planos técnicos con Eléctrica → inicio) y `registro` (directo a inicio de obra). La entrada es una sola: el tipo ajusta los requisitos.
- **Paquetes por etapa** en una sola función (`internal.stage_package`) que usan el gate, la revisión y los permisos de carga. Las funciones sensibles de 0012 se regeneraron copiándolas literalmente y cambiando solo los paquetes y la fase posterior a la autorización.
- **Tramitador**: una marca en la membresía (`can_submit`), no un rol. Uno o dos miembros activos con rol arquitecto, contratista o propietario. Por defecto, el arquitecto. Solo el tramitador sube y somete los paquetes de anteproyecto y planos técnicos. Lo designa el propietario (o Gobernanza) con `app.set_project_submitters`, y queda en el historial.
- **Versión de la normativa**: cada expediente guarda el Manual que prevalecía al abrirse (`norm_version`).

## Consecuencias

- Los datos existentes se migraron sin pérdida: `ampliacion`/`renovacion` → `remodelacion`, `area_anexa` → `anexo`, `otro` → `mantenimiento`; `terreno` → `solar`; `villa`/`vivienda` → `solar` con estatus `villa`.
- Los requisitos mínimos por etapa crecieron (formulario de entrega y cálculo de áreas en anteproyecto; contrato de energía y plano eléctrico en paneles). Siguen siendo provisionales hasta validarlos con Costasur.
- Paisajismo y «otro» se pueden subir en anteproyecto sin formar parte del paquete: no frenan la etapa.
- Abrir el expediente sigue siendo del propietario; que lo abra el tramitador se resuelve con la autorización tipificada de R2.1.

## Alternativas descartadas

- **Rol «tramitador»:** duplicaría permisos de roles que ya existen; la regla de los 13 roles se mantiene.
- **Flujos separados para paneles y mantenimiento:** el autor pidió una sola vía; la vía se deriva del tipo.
- **Mantener «obra menor»:** Costasur quiere eliminar el término.
