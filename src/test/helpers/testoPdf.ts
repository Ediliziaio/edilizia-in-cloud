import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

/** Il testo di ogni pagina di un PDF, letto senza programmi esterni: `pdftotext` non c'è su ogni computer. */
export async function pagineDelPdf(bytes: Uint8Array): Promise<string[]> {
  const pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: true }).promise;
  const pagine: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const { items } = await (await pdf.getPage(i)).getTextContent();
    pagine.push(items.map((x) => ("str" in x ? x.str + (x.hasEOL ? "\n" : "") : "")).join(""));
  }
  return pagine;
}
