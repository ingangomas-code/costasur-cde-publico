# ADR 0015 — Takeoff de planos y superposición con lo aprobado (mejora futura)

- **Estado:** Aceptada la etapa 1 de la superposición (16/12/2026). La fase 1 de abajo (base aprobada, alineación, diferencias de la huella por nivel y de los retiros, resolución por Arquitectura y compuerta) es obligatoria en la entrega a producción: así lo fija la sección 7.11 del informe técnico v1.1. Las fases 2 y 3 y el takeoff con IA siguen como propuesta.
- **Antes:** Propuesta (23/11/2026), como línea futura del TFM.
- **Relación:** amplía el takeoff de cumplimiento (R2.2, capa 1) y se apoya en el visor de planos (ADR 0014).

## Contexto

- **Lo que ya existe (capa 1):** el takeoff de cumplimiento compara las cifras del **Formulario de Entrega 01.01** con la normativa del sector y da cumple, aviso o falta dato. Es correcto, pero confía en lo que **declara** quien tramita.
- **El riesgo:** un retiro declarado de 3,00 m que en el plano mide 2,20 m pasa sin que nadie lo note.
- **El caso que lo motiva:** después de aprobar el anteproyecto, llegan los planos técnicos (eléctricos, sanitarios…) con un muro más cerca del lindero o elementos que no se sometieron. Como las áreas apenas cambian, la coherencia por áreas declaradas (R2.4) no lo detecta, y quedan aprobados planos con cosas que no se aceptaron.

## Propuesta

**1. Takeoff de planos, estilo STACK o PlanSwift.**

- **La escala**, sobre un PDF vectorial o un DWG convertido, se detecta de tres formas que se cruzan entre sí:
  - por las cotas: el texto «3.00» y la longitud de su línea de cota, con la mediana de todas;
  - por el cajetín («ESC 1:100») y el tamaño del papel;
  - por la barra de escala.
    Si no coinciden, se pide calibrar con una cota conocida. En un DWG no hace falta, porque tiene coordenadas reales (ADR 0014).
- **Herramientas deterministas** que dan las cifras: polígonos cerrados con su área, distancias, perímetros, conteos de símbolos y textos cercanos.
- **La IA dirige, no mide.** Mira la lámina, decide qué es cada cosa (huella del nivel 1, lindero, retiro frontal) y llama a la herramienta que mide. Es el mismo patrón de herramientas del asistente (ADR 0013).
- **El resultado se dibuja sobre el plano,** marca a marca. El revisor acepta, corrige o redibuja cada medición, y queda guardado quién la confirmó.
- **Comparación automática** de lo medido con el Formulario de Entrega, la normativa del sector y el anteproyecto aprobado.

**2. Superposición inteligente con el anteproyecto aprobado.**

- **Congelar lo aprobado:** con la carta del Directorio se guarda una «base aprobada» que no cambia: huella por nivel, linderos, BM/NPT, retiros y áreas.
- **Alinear cada plano técnico que llega**, de cualquier disciplina (se compara su base arquitectónica). Se intenta en este orden:
  - coordenadas reales;
  - linderos;
  - BM y norte;
  - silueta.
    Si la confianza es baja, se piden dos puntos homólogos. Nunca se adivina en silencio.
- **Diferencias con tolerancia** (5 cm y 0,5 m², ajustables por Gobernanza):
  - lo añadido y lo quitado, medido («muro norte 0,80 m más cerca del lindero; retiro 2,20 m < 3,00 m»);
  - su gravedad: incumple la norma, no aprobado, o igual.
- **Sin conflicto en el flujo:**
  - el plano se sube igual, y quien tramita ve las diferencias antes que el departamento;
  - Arquitectura resuelve cada una: cambio menor aceptado, exige corrección o vuelve a anteproyecto;
  - las que incumplen retiros impiden cerrar planos técnicos.

**3. Motor.** Un servicio de Python con ezdxf, shapely y pdf.js, o pdfplumber para el PDF vectorial. Para el PDF escaneado, OpenCV con detección de líneas y lectura de cotas, con menor confianza declarada. Nada mide con IA.

## Consecuencias

- **Requisito de entrega:** pedir DWG (o DXF) en el anteproyecto y en el proyecto ejecutivo. Con PDF escaneado solo se puede superponer a la vista, sin medir con garantía.
- **Pruebas:** con planos sintéticos de cambios conocidos:
  - un muro movido 0,80 m;
  - una terraza nueva;
  - el mismo plano girado, trasladado o en milímetros (debe dar cero diferencias);
  - muros con huecos;
  - un plano eléctrico con su base arquitectónica.
    Los planos reales se prueban solo en local.
- **Fases propuestas:**
  1. Base aprobada, alineación y diferencias de la huella por nivel con los retiros, y la tarjeta de diferencias.
  2. Takeoff sobre PDF vectorial con escala por cotas y la IA que dirige; NPT y planos de otras disciplinas.
  3. Alturas desde elevaciones y secciones; PDF escaneado; la explicación en lenguaje llano.
