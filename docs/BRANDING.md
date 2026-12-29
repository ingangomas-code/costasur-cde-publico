# Identidad visual Costasur — guía para el CDE

Fuente: paquete oficial `costasur-branding-completo.zip` (proporcionado por el autor), sitio https://costasur.com.do/. Los SVG están en `web/public/brand/` y se sirven en `/brand/<archivo>.svg`.

## Paleta oficial

| Token               | HEX                                                 | Uso en el CDE                                                                      |
| ------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `--costasur-verde`  | `#008729`                                           | Identidad principal, acciones primarias, títulos institucionales, acentos de marca |
| `--costasur-azul`   | `#0189D3`                                           | Enlaces, acciones secundarias, gráficos, animaciones de agua                       |
| `--costasur-oscuro` | `#0F172A`                                           | Barra de navegación, cabeceras oscuras, pantallas de entrada                       |
| `--costasur-negro`  | `#1A1A1A`                                           | Texto técnico, documentos y planos en B/N                                          |
| Fondo claro         | `#F1F5F9` / `#F8FAFC`                               | Fondos de la aplicación                                                            |
| Texto               | `#1E293B` · secundario `#64748B` · bordes `#E2E8F0` | Tipografía y líneas                                                                |

Reglas:

- La marca (verde/azul) identifica a Costasur; los **colores de estado** siguen siendo semánticos (PRD §12): azul = obra activa, ámbar = revisión o inspección pendiente, rojo = crítica/paralizada, verde = finalizada/aprobada. Para no confundir marca y estado, los estados usan insignias con icono y texto, nunca solo color.
- El azul marino `#001e40` del MVP anterior **no** es de la marca: se sustituye por esta paleta.
- Contraste mínimo WCAG AA (4,5:1 en texto). El verde `#008729` sobre blanco cumple para texto normal; el azul `#0189D3` sobre blanco solo para texto grande o iconos: para texto pequeño, oscurecerlo.

## Archivos SVG

| Archivo                                          | Uso                                                     |
| ------------------------------------------------ | ------------------------------------------------------- |
| `01-costasur-isotipo-color.svg`                  | Avatar de la app, sellos, marca de agua, estados vacíos |
| `02-costasur-isotipo-monocromo-negro.svg`        | Impresión B/N, sellos en PDF                            |
| `03-costasur-isotipo-blanco.svg`                 | Sobre fondos oscuros o de color                         |
| `04-costasur-imagotipo-horizontal-color.svg`     | Cabeceras claras, informes y membretes                  |
| `05-costasur-imagotipo-horizontal-blanco.svg`    | **Barra de navegación oscura** del CDE, pies de página  |
| `06-costasur-imagotipo-horizontal-monocromo.svg` | Contratos, cartas, anexos técnicos sin color            |
| `07-costasur-imagotipo-vertical-color.svg`       | Pantalla de entrada / splash, portadas                  |
| `08-costasur-favicon.svg`                        | Favicon (ya enlazado en `web/index.html`)               |

Además, el logotipo corporativo original (exportado de Illustrator, con la tipografía real de la marca):

| Archivo                            | Uso                                                          |
| ---------------------------------- | ------------------------------------------------------------ |
| `09-costasur-logotipo-blanco.svg`  | Sobre fotos o fondos oscuros                                 |
| `10-costasur-logotipo-grafito.svg` | Pantalla de entrada (`BootSplash`) y fondos claros           |
| `fondos/casa-de-campo-*.webp`      | Fotos de la entrada (ilustraciones generadas con IA, Gemini) |

Tamaños mínimos: imagotipo horizontal 110 px; isotipo 24 px. Área de respeto: 15 % del ancho del isotipo.

## Animación

Los SVG traen grupos con id para animar al incrustarlos en línea (como componente React, no como `<img>`):
`#isotipo-costasur`, `#domo-ave`, `#ola-superior`, `#ola-inferior`, `#tipografia-costasur`.

Animaciones de referencia del paquete:

```css
@keyframes costasurOlas {
  0%,
  100% {
    transform: translateX(0) translateY(0);
  }
  50% {
    transform: translateX(6px) translateY(-3px);
  }
}
@keyframes costasurTrazo {
  /* dibuja el contorno y luego rellena */
  0% {
    stroke-dashoffset: 1200;
    fill-opacity: 0.12;
  }
  65% {
    stroke-dashoffset: 0;
    fill-opacity: 0.25;
  }
  100% {
    stroke-dashoffset: 0;
    fill-opacity: 1;
  }
}
@keyframes costasurFlotar {
  0%,
  100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(-10px);
  }
}
@keyframes costasurPulso {
  0%,
  100% {
    transform: scale(1);
  }
  50% {
    transform: scale(1.06);
  }
}
```

Uso recomendado en el CDE (sobrio, nada de animación permanente en pantallas de trabajo):

- **Carga / splash:** trazo del `#domo-ave` + olas desplazándose → reemplaza el "Cargando…".
- **Estados vacíos:** isotipo con olas lentas.
- **Entrada (selector de persona):** imagotipo vertical con trazo una sola vez.
- Respetar `prefers-reduced-motion: reduce` (sin animación).

## Interfaz del CDE (ADR 0020, variante C con acabado Cristal)

Los colores oficiales de arriba son para el **logo y la identidad**. La interfaz usa sus propios valores (ADR 0023), definidos como tokens en `web/src/index.css`. Ningún componente debe usar colores ni tamaños sueltos; el guardián `npm run style:guard -w web` lo vigila.

**Color**

| Token                                      | Valor                       | Uso                                                                 |
| ------------------------------------------ | --------------------------- | ------------------------------------------------------------------- |
| `ink`                                      | #0C211A                     | Títulos y texto fuerte                                              |
| `muted`                                    | #4D6159                     | Texto secundario (AA sobre todas las superficies)                   |
| `subtle`                                   | #73877E                     | Iconos, puntos y separadores; nunca texto                           |
| `accent`                                   | #007A2B                     | Verde Costasur: acción principal, aprobar, sellar, selección y foco |
| `accent-mid` / `accent-soft`               | #1C9148 / #E5F4EA           | Puntos de estado y barras / fondos de selección                     |
| `accent-blue`                              | #0A78BB                     | «En revisión», «Para cruce» e información gráfica                   |
| `danger-mid`                               | #D0483B                     | Gráficos y estados de alerta (no texto)                             |
| `canvas` / `canvas-side` / `canvas-sunken` | #FFFFFF / #F2F7F4 / #F1F6F3 | Fondo, barra lateral y lienzo                                       |

**Tipografía**

- **Fuentes:** Geist para leer y para los títulos de sección (`font-sans` y `font-display`; ADR 0022); Montserrat, la letra del logotipo, para el título de cada pantalla y las cifras grandes (`font-title`; ADR 0023) y en el splash.
- **Escala de texto:** `text-display` 27, `text-title` 18, `text-heading` 16, `text-body` 15, `text-small` 14, `text-label` 14 (peso 500) y `text-caption` 13.
- **Antetítulos:** sin mayúsculas espaciadas.

**Forma**

- **Radios:** `rounded-control` 20 px (lados redondos en los controles), `rounded-panel` 18 px y `rounded-dialog` 24 px.
- **Elevación:** `e0` es solo el borde; `e1` es para menús y barras flotantes; `e2` es para diálogos.
- **Botones:** `primary` verde Costasur; `confirm`, para aprobar o sellar; `secondary` con borde; `ghost`.
- **Estados:** punto de color o icono, siempre con texto.

**Iconos**

- Material Symbols con trazo fino: peso 300 y grado −25.
- Los formatos de archivo usan `FormatIcon`: PDF con hoja de líneas, DWG con pluma, imagen con marco e IFC con cubo. Son trazos de Lucide, con licencia ISC.

**Acabado Cristal**

- Lo activa cada persona con el botón de acabado de la barra superior.
- Es la misma interfaz con paneles translúcidos sobre la foto de Casa de Campo desenfocada y controles en pastilla (`web/src/styles/glass.css`, bajo `[data-finish="glass"]`).
- **Por defecto:** Sólido.
- **Vuelve solo a Sólido** si el sistema pide reducir la transparencia, si el navegador no desenfoca o si el equipo es modesto.
- **Siempre opacos:** el plano, los diálogos y el texto largo.
