export async function unisciDocumenti(ids: string[], leggi: (id: string) => Promise<Blob>, progresso: (n: number) => void) {
  const { PDFDocument } = await import("pdf-lib");
  const unico = await PDFDocument.create();
  let n = 0;
  for (const id of new Set(ids)) {
    progresso(++n);
    const doc = await PDFDocument.load(await (await leggi(id)).arrayBuffer());
    if (!doc.getPageCount()) throw new Error("PDF vuoto");
    for (const page of await unico.copyPages(doc, doc.getPageIndices())) unico.addPage(page);
  }
  if (!n) throw new Error("Selezione vuota");
  return new Blob([new Uint8Array(await unico.save())], { type: "application/pdf" });
}
