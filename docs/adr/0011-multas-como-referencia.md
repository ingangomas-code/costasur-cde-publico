# ADR 0011 — Multas y tasas como referencia: el CDE no cobra

- **Estado:** aceptada (decisiones D2 y D8 del autor, 21/11/2026; R3.5, 22/11/2026)
- **Ámbito:** sanciones de Control de Obras (migración 0068), tasa de licencia del Registro de Obra (migración 0064), base de conocimiento `kb`

## Contexto

El Manual del Contratista 2026 (§9) trae un tarifario de 38 infracciones con montos en dólares, reincidencia que duplica el monto, un plazo de 5 días hábiles para pagar y, si no se paga, el cargo a la cuenta de servicios del propietario. El Formulario de Registro de Obra 01.05 añade la tasa de licencia (RD$ 1 000), que el propietario asume si el contratista no la paga.

El CDE no es un sistema contable ni de cobros. La regla 3 del proyecto excluye los módulos financieros, y la G8 del plan de reorientación lo deja escrito: no hay cobros.

## Decisión

- **Los montos son referencia.** El catálogo (`kb.infractions`, desde `fixtures/costasur/datos/infracciones.json`) guarda el monto en USD, la unidad (fijo, por semana o por m²) y la gravedad. La tasa de licencia está en `kb` → `registro_obra`.
- **La base de datos calcula lo que dice el Manual**, para que todos vean lo mismo:
  - El monto de referencia de una sanción es base × cantidad, ×2 si la misma infracción ya se sancionó en el expediente (reincidencia; el factor está en `kb` → `infracciones`).
  - El plazo es de 5 días hábiles desde que se emite la sanción.
  - El estado de pago es pendiente → saldada (Control de Obras lo registra) o, si vence el plazo sin saldarse, **cargada a la cuenta de servicios**. Esto último lo marca la revisión diaria, que avisa al propietario y a Control de Obras.
- **El CDE no mueve dinero:** no hay saldos, facturas, pasarela ni cuenta de servicios. Registrar el pago es dejar constancia de que se hizo fuera del CDE (en Costasur), con una nota opcional, por ejemplo el número de recibo. La tasa de licencia se acredita con un comprobante subido al expediente.
- **Las notas del CDE** precisan algunas infracciones con las decisiones normativas; viven en `kb.infractions.cde_note` y la pantalla las muestra al elegir la infracción:
  - I2: horario sin sábados.
  - I3: abandono, 1 000 USD por semana tras 30 días (provisional).
  - I4: separación de los paneles de 10 cm.
  - I5: verja de madera y zinc verde foresta de 1,83 m.
- **Quién sanciona:** Control de Obras del expediente. El destinatario es el contratista o el arquitecto, que ve la sanción y la puede responder (ciclo de amonestaciones de la migración 0030).

## Consecuencias

- Cambiar un monto, el factor de reincidencia o el plazo es cambiar los datos de `kb` (`npm run db:kb`), sin tocar código. Las sanciones ya emitidas conservan el monto con que se emitieron.
- El catálogo no tiene clave foránea desde las sanciones, porque se recarga entero; el código lo validan las funciones `app.*`, que son la única vía de escritura.
- Si Costasur quisiera integrar su sistema de cobros, el CDE expondría las sanciones con su estado; no se construye un módulo de cobro dentro del CDE.

## Alternativas descartadas

- **Registrar pagos y saldos en el CDE.** Es un módulo financiero, y queda fuera del alcance (regla 3, G8).
- **Ocultar los montos.** El Manual los publica y la reincidencia los duplica; mostrarlos como referencia evita discusiones y es lo que el inspector necesita en sitio.
