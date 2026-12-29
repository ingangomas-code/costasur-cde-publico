/*
 * Sello del juego ejecutivo (R2.5): estampa en cada página de un plano PDF el sello de
 * Planificación y Diseño, la marca «SIMULACIÓN · NO VÁLIDO» y un QR a la verificación pública.
 *
 * El sello va abajo a la derecha de la página tal como se ve (respeta /Rotate y el CropBox), con
 * un tamaño proporcional a la hoja. El PDF original no se modifica: se devuelve una copia.
 */
import { SEAL_LOGO, SEAL_RGB, SEAL_TEXT } from "@cde/shared";
import {
  concatTransformationMatrix,
  degrees,
  EncryptedPDFError,
  PDFDocument,
  type PDFFont,
  type PDFPage,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  StandardFonts,
} from "pdf-lib";
import QRCode from "qrcode";

export class SealError extends Error {}

export interface SealInfo {
  /** URL pública de verificación que codifica el QR. */
  verifyUrl: string;
  projectCode: string;
  versionNumber: number;
  checksum: string;
}

const RED = rgb(...SEAL_RGB);
const INK = rgb(0.13, 0.13, 0.13);
const WHITE = rgb(1, 1, 1);

/** Diseño base del sello: 300 × 108 pt; se escala a la hoja. */
const BASE_W = 300;
const BASE_H = 108;

/** Quita los caracteres que Helvetica (WinAnsi) no sabe dibujar. */
function safe(font: PDFFont, text: string): string {
  return [...text]
    .map((char) => {
      try {
        font.encodeText(char);
        return char;
      } catch {
        return "?";
      }
    })
    .join("");
}

function wrap(font: PDFFont, text: string, size: number, width: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of text.split(/\s+/)) {
    const next = current ? `${current} ${word}` : word;
    if (current && font.widthOfTextAtSize(next, size) > width) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function roundedRect(w: number, h: number, r: number): string {
  return [
    `M ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h - r}`,
    `A ${r} ${r} 0 0 1 ${w - r} ${h} H ${r} A ${r} ${r} 0 0 1 0 ${h - r}`,
    `V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`,
  ].join(" ");
}

/**
 * Lleva el dibujo a coordenadas «como se ve la página»: origen abajo a la izquierda del CropBox
 * y ejes girados según /Rotate. Devuelve el ancho y el alto visibles.
 */
function visualFrame(page: PDFPage): { width: number; height: number } {
  const box = page.getCropBox();
  const angle = (((page.getRotation().angle % 360) + 360) % 360) as 0 | 90 | 180 | 270;
  const { x, y, width: w, height: h } = box;
  const matrix: Record<typeof angle, [number, number, number, number, number, number]> = {
    0: [1, 0, 0, 1, x, y],
    90: [0, 1, -1, 0, x + w, y],
    180: [-1, 0, 0, -1, x + w, y + h],
    270: [0, -1, 1, 0, x, y + h],
  };
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(...(matrix[angle] ?? matrix[0])),
  );
  return angle === 90 || angle === 270 ? { width: h, height: w } : { width: w, height: h };
}

function drawQr(page: PDFPage, text: string, x: number, y: number, size: number) {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const count = qr.modules.size;
  const quiet = 2;
  const cell = size / (count + quiet * 2);
  page.drawRectangle({ x, y, width: size, height: size, color: WHITE });
  for (let row = 0; row < count; row++) {
    let start = -1;
    for (let col = 0; col <= count; col++) {
      const dark = col < count && qr.modules.get(row, col);
      if (dark && start < 0) start = col;
      if (!dark && start >= 0) {
        page.drawRectangle({
          x: x + (quiet + start) * cell,
          y: y + size - (quiet + row + 1) * cell,
          // Un poco de solape entre módulos: sin rendijas blancas al imprimir o rasterizar.
          width: (col - start) * cell + cell * 0.04,
          height: cell * 1.04,
          color: INK,
        });
        start = -1;
      }
    }
  }
}

function drawSeal(
  page: PDFPage,
  fonts: { regular: PDFFont; bold: PDFFont },
  info: SealInfo,
  frame: { width: number; height: number },
) {
  const short = Math.min(frame.width, frame.height);
  const sealW = Math.max(200, Math.min(420, short * 0.42));
  const s = sealW / BASE_W;
  const sealH = BASE_H * s;
  const margin = Math.max(14, short * 0.025);
  const left = frame.width - margin - sealW;
  const bottom = margin + 12 * s;
  const top = bottom + sealH;

  // Fondo blanco para que el sello se lea sobre el dibujo del plano.
  page.drawSvgPath(roundedRect(BASE_W, BASE_H, 9), {
    x: left,
    y: top,
    scale: s,
    color: WHITE,
    opacity: 0.94,
    borderColor: RED,
    borderWidth: 0.9,
  });

  // Logotipo (caja 100 × 100 dentro de 88 pt).
  const logo = { x: left + 9 * s, y: top - 10 * s, scale: 0.88 * s };
  for (const path of [SEAL_LOGO.sun, SEAL_LOGO.crest, ...SEAL_LOGO.waves]) {
    page.drawSvgPath(path, { ...logo, borderColor: RED, borderWidth: 1.6 });
  }
  page.drawCircle({
    x: logo.x + SEAL_LOGO.eye.cx * logo.scale,
    y: logo.y - SEAL_LOGO.eye.cy * logo.scale,
    size: SEAL_LOGO.eye.r * logo.scale,
    borderColor: RED,
    borderWidth: 0.7 * s,
  });

  // Textos.
  const textX = left + 106 * s;
  const textW = (BASE_W - 106 - 10) * s;
  const text = (value: string, y: number, size: number, bold = false) =>
    page.drawText(value, {
      x: textX,
      y: top - y * s,
      size: size * s,
      font: bold ? fonts.bold : fonts.regular,
      color: RED,
    });
  text(SEAL_TEXT.organization, 17, 9.2);
  text(SEAL_TEXT.department, 29, 9.2);
  const titleSize = Math.min(18, textW / fonts.bold.widthOfTextAtSize(SEAL_TEXT.title, 1) / s);
  text(SEAL_TEXT.title, 50, titleSize, true);
  text(SEAL_TEXT.noteTitle, 61, 5.4, true);
  wrap(fonts.regular, SEAL_TEXT.note, 4.7 * s, textW).forEach((value, index) =>
    text(value, 68 + index * 5.7, 4.7),
  );

  // Marca de simulación: cinta roja sobre el borde superior del sello (no tapa el texto).
  const markSize = 7.5 * s;
  const markW = fonts.bold.widthOfTextAtSize(SEAL_TEXT.simulation, markSize);
  const ribbonH = 13 * s;
  const ribbonW = markW + 16 * s;
  page.drawSvgPath(roundedRect(ribbonW / s, ribbonH / s, 6.5), {
    x: left + sealW - 14 * s - ribbonW,
    y: top + ribbonH / 2,
    scale: s,
    color: RED,
  });
  page.drawText(SEAL_TEXT.simulation, {
    x: left + sealW - 14 * s - ribbonW + 8 * s,
    y: top - markSize * 0.36,
    size: markSize,
    font: fonts.bold,
    color: WHITE,
  });

  // QR a la izquierda del sello y referencia debajo.
  drawQr(page, info.verifyUrl, left - sealH - 6 * s, bottom, sealH);
  const caption = safe(
    fonts.regular,
    `Verificación: ${info.verifyUrl} · ${info.projectCode} · v${info.versionNumber} · sha256 ${info.checksum.slice(0, 16)}…`,
  );
  const captionSize = Math.min(
    5.2 * s,
    (sealW + sealH + 6 * s) / fonts.regular.widthOfTextAtSize(caption, 1),
  );
  page.drawText(caption, {
    x: frame.width - margin - fonts.regular.widthOfTextAtSize(caption, captionSize),
    y: bottom - 8 * s,
    size: captionSize,
    font: fonts.regular,
    color: INK,
  });
}

/** Marca de agua tenue en diagonal: la simulación no se puede recortar con el sello. */
function drawWatermark(page: PDFPage, bold: PDFFont, frame: { width: number; height: number }) {
  const angle = Math.atan2(frame.height, frame.width);
  const diagonal = Math.hypot(frame.width, frame.height);
  const size = (diagonal * 0.6) / bold.widthOfTextAtSize(SEAL_TEXT.simulation, 1);
  const width = bold.widthOfTextAtSize(SEAL_TEXT.simulation, size);
  page.drawText(SEAL_TEXT.simulation, {
    x: frame.width / 2 - (Math.cos(angle) * width) / 2 + (Math.sin(angle) * size) / 3,
    y: frame.height / 2 - (Math.sin(angle) * width) / 2 - (Math.cos(angle) * size) / 3,
    size,
    font: bold,
    color: RED,
    opacity: 0.1,
    rotate: degrees((angle * 180) / Math.PI),
  });
}

/** Devuelve una copia del PDF con el sello en cada página. */
export async function sealPdf(bytes: Uint8Array, info: SealInfo): Promise<Uint8Array> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    if (error instanceof EncryptedPDFError) {
      throw new SealError("El PDF está protegido con contraseña: no se puede sellar");
    }
    throw new SealError("El archivo no es un PDF válido: no se puede sellar");
  }
  const fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
  };
  for (const page of doc.getPages()) {
    const frame = visualFrame(page);
    drawWatermark(page, fonts.bold, frame);
    drawSeal(page, fonts, info, frame);
    page.pushOperators(popGraphicsState());
  }
  doc.setSubject(`Plano sellado (simulación) · ${info.projectCode} · v${info.versionNumber}`);
  return doc.save();
}
