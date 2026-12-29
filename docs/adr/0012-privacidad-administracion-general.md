# ADR 0012 — Administración General no ve datos personales de los propietarios

- **Estado:** aceptada (regla del autor del 21/11/2026; aplicada tras las pruebas manuales del 22/11/2026, hallazgo B)
- **Ámbito:** API de expedientes y de gobierno de usuarios (migración 0072), áreas de la web (`web/src/app/areas.ts`)

## Contexto

La regla del proyecto dice que Administración General supervisa el trabajo de los departamentos (pendientes, atrasos, responsables) y nunca ve datos personales de los propietarios. Las pruebas manuales del 22/11/2026 encontraron que no se cumplía:

- La tabla «Usuarios del CDE» le mostraba 78 correos de propietarios, y la API también traía sus teléfonos.
- El detalle de un expediente traía el correo del propietario.
- Del MVP venía que `admin_general` entraba en todas las áreas, incluidos los portales personales del propietario, del arquitecto y del contratista.

## Decisión

- **Regla en la base de datos:** `app.hides_owner_data(usuario)` es verdadera cuando quien mira es Administración General sin rol de Gobernanza y el usuario es un propietario (rol `propietario` o titular de un activo) distinto de él.
- **Expedientes:** para Administración, el miembro propietario aparece como «Propietario», sin nombre ni correo. Los profesionales y el personal de Costasur se ven igual que antes.
- **Gobierno de usuarios:** Administración no ve las cuentas de propietarios. No aparecen en la lista ni en la búsqueda; el detalle y las ediciones (estado, roles, membresías) responden 404. Esas cuentas las gestiona Gobernanza.
- **Áreas de la web:** Administración ya no entra a los portales personales (`/propietario`, `/arquitecto`, `/contratista`). Conserva sus áreas, las de los departamentos, Control de Obras y Arquitectura, y sus funciones de Directorio de Planificación (carta, prórrogas, áreas anexas).

## Consecuencias

- Si Gobernanza y Administración recaen en la misma persona, esa persona ve los datos: gobernar cuentas los necesita.
- Una pantalla nueva que muestre personas debe leerlas por la API, nunca de `profiles` directamente desde la web. La prueba `api/test/admin-privacy.test.ts` cubre el expediente y el gobierno de usuarios.
- Pendiente de confirmar con Costasur: si Administración debe ver el nombre del propietario en algún caso (por ejemplo, para firmar la carta del Directorio).
