/** Copia di lettura. Non sostituisce il preventivo originale e non include comandi di firma. */
export async function estrattoStudio(bytes: Uint8Array, pagine: number[]) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const originale = await PDFDocument.load(bytes);
  const numeri = [...new Set(pagine)].sort((a, b) => a - b);
  if (
    !numeri.length ||
    numeri.some(
      (n) => !Number.isInteger(n) || n < 1 || n > originale.getPageCount(),
    )
  )
    throw Error("Pagine non valide");
  const doc = await PDFDocument.create();
  doc.setTitle("Estratto indicativo del preventivo");
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const fogli = await doc.embedPdf(
    originale,
    numeri.map((i) => i - 1),
  );
  for (const [i, foglio] of fogli.entries()) {
    const { width, height } = foglio;
    const fascia = Math.min(25, height * 0.06);
    const scala = (height - fascia) / height;
    const pagina = doc.addPage([width, height]);
    pagina.drawPage(foglio, {
      x: (width - width * scala) / 2,
      xScale: scala, yScale: scala,
    });
    pagina.drawRectangle({
      x: 0,
      y: height - fascia,
      width,
      height: fascia,
      color: rgb(0.1, 0.24, 0.25),
    });
    const testo =
      `ESTRATTO INDICATIVO   ${i+1}/${fogli.length}     ·     Originale pag. ${numeri[i]}/${originale.getPageCount()}     ·     Condizioni e accettazione nel preventivo completo.`;
    pagina.drawText(testo, {
      x: 14,
      y: height - fascia * 0.65,
      size: Math.min(8, fascia * 0.4, Math.max(1,width - 28) / font.widthOfTextAtSize(testo, 1)),
      font,
      color: rgb(1, 1, 1),
    });
  }
  return new Uint8Array(await doc.save());
}
