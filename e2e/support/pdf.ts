/**
 * PDF de prueba generado en el propio test (PDF 1.4, una página A4, Helvetica).
 * Mismo título → mismos bytes; el texto sirve para reconocerlo en el visor.
 */
function pdfString(text: string): string {
  const latin1 = [...text].map((char) => (char.charCodeAt(0) > 255 ? "?" : char)).join("");
  return `(${latin1.replace(/[\\()]/g, (match) => `\\${match}`)})`;
}

export function buildPdf(title: string, subtitle = "Documento de prueba E2E"): Buffer {
  const content = [
    "0.2 0.2 0.2 RG 1.5 w 30 30 535 782 re S",
    `BT /F1 16 Tf 50 770 Td ${pdfString("COSTASUR CDE - PRUEBA E2E")} Tj ET`,
    `BT /F1 13 Tf 50 720 Td ${pdfString(title)} Tj ET`,
    `BT /F1 10 Tf 50 700 Td ${pdfString(subtitle)} Tj ET`,
  ].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R " +
      "/Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];

  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body, "latin1"));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body, "latin1");
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

/** Archivo listo para `locator.setInputFiles`. */
export function pdfFile(filename: string, title = filename) {
  return { name: filename, mimeType: "application/pdf", buffer: buildPdf(title) };
}
