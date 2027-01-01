import { preparaDocumento, MAX_DOCUMENTO_BYTE, MAX_PAGINE_DDT, mimeDocumento } from "./preparaDocumento";
import { convertiWebpDocumento } from "@/lib/files/qualitaDocumento";

/** L'orientamento del JPEG non viene applicato automaticamente da pdf-lib. */
export function orientamentoJpeg(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 2;
  if (bytes.length < 4 || view.getUint16(0) !== 0xffd8) return 1;
  while (p + 4 <= bytes.length && bytes[p] === 0xff) {
    const marker = bytes[p + 1], size = view.getUint16(p + 2), end = p + 2 + size;
    if (marker === 0xda || marker === 0xd9 || size < 2 || end > bytes.length) break;
    if (marker === 0xe1 && size >= 16 && view.getUint32(p + 4) === 0x45786966 && view.getUint16(p + 8) === 0) {
      const tiff = p + 10, little = view.getUint16(tiff) === 0x4949;
      if ((!little && view.getUint16(tiff) !== 0x4d4d) || view.getUint16(tiff + 2, little) !== 42) return 1;
      const directory = tiff + view.getUint32(tiff + 4, little);
      if (directory < tiff || directory + 2 > end) return 1;
      const count = view.getUint16(directory, little);
      for (let i = 0; i < count; i++) {
        const entry = directory + 2 + i * 12;
        if (entry + 12 > end) break;
        if (view.getUint16(entry, little) === 0x0112 && view.getUint16(entry + 2, little) === 3 && view.getUint32(entry + 4, little) === 1) {
          const value = view.getUint16(entry + 8, little);
          return value >= 1 && value <= 8 ? value : 1;
        }
      }
    }
    p = end;
  }
  return 1;
}

/**
 * Le pagine selezionate sono UNA bolla: un PDF di lettura unico, senza
 * rasterizzare i PDF. Solo le foto con un contorno riconosciuto vengono raddrizzate. Gli originali restano al chiamante.
 */
export async function preparaPagineBolla(files: ReadonlyArray<File>, signal?: AbortSignal, copie: readonly (File | null | undefined)[] = []): Promise<File> {
  signal?.throwIfAborted();
  if (!files.length) throw new Error("Scegli almeno una pagina della bolla.");
  if (files.length > MAX_PAGINE_DDT) throw new Error(`Scegli al massimo ${MAX_PAGINE_DDT} file per una bolla, oppure raccogli le pagine in un PDF.`);
  if (files.reduce((n, f) => n + f.size, 0) > MAX_DOCUMENTO_BYTE) throw new Error("Le pagine della bolla superano complessivamente 18 MB. Nessuna pagina è stata inviata.");
  // undefined = automatico, null = foto intera, File = anteprima approvata.
  const prepara = (index: number) => preparaDocumento(copie[index] ?? files[index], copie[index] === undefined ? { signal } : undefined);
  if (files.length === 1) {
    const unico = await prepara(0); signal?.throwIfAborted();
    return unico.lettura;
  }
  const { PDFDocument, pushGraphicsState, popGraphicsState, concatTransformationMatrix } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  for (const [index, file] of files.entries()) {
    signal?.throwIfAborted();
    try {
      let { lettura } = await prepara(index);
      signal?.throwIfAborted();
      if (mimeDocumento(lettura) === "image/webp") {
        lettura = await convertiWebpDocumento(lettura);
        signal?.throwIfAborted();
      }
      const mime = mimeDocumento(lettura);
      const bytes = new Uint8Array(await lettura.arrayBuffer());
      signal?.throwIfAborted();
      if (mime === "application/pdf") {
        const source = await PDFDocument.load(bytes);
        if (!source.getPageCount()) throw new Error("Il PDF non contiene pagine.");
        for (const page of await pdf.copyPages(source, source.getPageIndices())) { signal?.throwIfAborted(); pdf.addPage(page); }
      } else {
        const image = mime === "image/jpeg" ? await pdf.embedJpg(bytes) : mime === "image/png" ? await pdf.embedPng(bytes) : null;
        if (!image) throw new Error("Formato della foto non leggibile: scegli JPG o PNG.");
        const w = image.width, h = image.height, orientation = mime === "image/jpeg" ? orientamentoJpeg(bytes) : 1;
        const swap = orientation >= 5, width = swap ? h : w, height = swap ? w : h;
        const scale = Math.min(1, 842 / Math.max(width, height));
        const transforms: Record<number, [number, number, number, number, number, number]> = {
          1: [1, 0, 0, 1, 0, 0], 2: [-1, 0, 0, 1, w, 0], 3: [-1, 0, 0, -1, w, h], 4: [1, 0, 0, -1, 0, h],
          5: [0, -1, -1, 0, h, w], 6: [0, -1, 1, 0, 0, w], 7: [0, 1, 1, 0, 0, 0], 8: [0, 1, -1, 0, h, 0],
        };
        const page = pdf.addPage([width * scale, height * scale]);
        const matrix = transforms[orientation].map(n => n * scale) as [number, number, number, number, number, number];
        page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matrix));
        page.drawImage(image, { x: 0, y: 0, width: w, height: h });
        page.pushOperators(popGraphicsState());
      }
    } catch (error) {
      signal?.throwIfAborted();
      throw new Error(`${file.name}: ${error instanceof Error ? error.message : "Preparazione non riuscita"} Nessuna pagina è stata inviata.`, {cause: error});
    }
  }
  const bytes = await pdf.save();
  signal?.throwIfAborted();
  if (bytes.byteLength > MAX_DOCUMENTO_BYTE) throw new Error("Il PDF di lettura supera 18 MB. Riduci il peso delle foto: nessuna pagina è stata inviata.");
  return new File([bytes as unknown as BlobPart], "bolla-tutte-le-pagine.pdf", { type: "application/pdf" });
}
