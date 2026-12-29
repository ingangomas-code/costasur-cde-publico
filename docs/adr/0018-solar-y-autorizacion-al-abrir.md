# ADR 0018 — Solar solo con obra nueva o limpieza, y abrir el proyecto ya es la autorización

- **Estado:** Aceptada (28/11/2026). Decisiones del autor.
- **Implementación:**
  - Base de datos: migración `0085_solar_y_autorizacion_al_abrir.sql`.
  - API: `api/src/routes/assignments.ts` y `api/src/lib/authorization-letter-pdf.ts`.
  - Web: `web/src/features/assignment/`, `NewProjectModal`, `OwnerAuthorizationCard` y la solicitud de apertura para el arquitecto (`ContractorNewProjectModal`).

## Contexto

- El formulario ofrecía los siete tipos de trámite también para un solar vacío. Una remodelación, un anexo o una ampliación no tienen sentido sobre un solar sin construir.
- Al abrir el proyecto, el propietario ponía el correo del arquitecto. Después tenía que «autorizar a su profesional» en la ficha (licencia, alcance, quién somete) o adjuntar una carta. Para un propietario que no es técnico eran pasos de más.
- La carta de autorización firmada es lo que usa un arquitecto o un contratista cuando el propietario no usa el sistema.

## Decisión

1. **Un solar sin construir solo admite obra nueva o limpieza del solar** (vía de mantenimiento), impuesto en la base de datos.
   - La verja perimetral va con los planos aprobados de la obra nueva; no es un trámite aparte.
   - La limpieza de un solar solo puede pasar a obra nueva.
2. **Abrir el proyecto desde el perfil del propietario es la autorización.**
   - El propietario pone el correo de su arquitecto **o** de su contratista.
   - El CDE registra la autorización (evidencia `cde`, alcance «todo», esa persona como tramitador) y genera la **carta de autorización** con esos datos. El propietario no llena nada.
   - La carta es un PDF que se arma desde la base de datos. Administración General la ve sin el nombre del propietario (ADR 0012).
3. **El profesional acepta el encargo** con un clic («Encargos por aceptar» en su portal), y puede indicar su licencia.
   - Al aceptar, la autorización queda vigente y el expediente pasa a la fase siguiente.
   - Si lo rechaza, sale del expediente y se avisa al propietario, que puede desistir y abrirlo con otro profesional.
4. **Propietario que no usa el sistema:**
   - El arquitecto o el contratista pide la apertura desde su perfil («Solicitar apertura»; antes solo podía el contratista).
   - Legal y Control de Obras confirman la propiedad y el titular.
   - Después, el profesional sube la carta firmada y la valida **Arquitectura** (R2.1).

## Consecuencias

- La confirmación en la ficha (`app.confirm_owner_authorization`) sigue disponible para **cambiar** la autorización (otro profesional, alcance o quién somete); la generada al abrir queda sustituida y en el historial.
- Con el encargo pendiente, el profesional todavía no es miembro activo: ve sus encargos y la carta, pero no el resto del expediente.
- Las pruebas que abrían remodelaciones o paneles sobre el lote demo usan la villa libre del propietario (`freeOwnerLot(tx, tipo)`).
- El generador del poblado dejaba dos remodelaciones sobre solares. Ahora son obras nuevas, con el mismo sorteo, así que el resto del poblado no cambia. En la base en uso se corrigieron con auditoría.
