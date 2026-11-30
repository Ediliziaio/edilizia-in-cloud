import { bytesToBase64 } from "./base64.ts";
import { parteDocumentoDdt } from "./lettoreDdt.ts";
import { contaPaginePdfCompleto } from "./sceltaModelloLettura.ts";

export interface OriginaleLettura { bytes: Uint8Array; mime: string; nome: string }
type Parte = Awaited<ReturnType<typeof parteDocumentoDdt>> | { type: "text"; text: string };

export async function pagineDegliOriginali(originali: OriginaleLettura[]): Promise<number | null> {
  let totale = 0;
  for (const f of originali) {
    const n = f.mime === "application/pdf" ? await contaPaginePdfCompleto(f.bytes) : 1;
    if (!n) return null;
    totale += n;
  }
  return totale;
}

/** Nella seconda lettura invia soltanto le pagine indicate, mantenendo il numero originale. */
export async function partiPerRilettura(originali: OriginaleLettura[], pagine: number[]): Promise<Parte[]> {
  if (!pagine.length) return [];
  const richieste = new Set(pagine.filter(p => Number.isInteger(p) && p > 0));
  const parti: Parte[] = [];
  let prima = 1;
  try {
    for (const f of originali) {
      if (f.mime !== "application/pdf") {
        if (richieste.has(prima)) parti.push({ type: "text", text: `Pagina originale ${prima}: ${f.nome}` }, await parteDocumentoDdt({ bytes: f.bytes, base64: bytesToBase64(f.bytes), mime: f.mime, fileName: f.nome }));
        prima++;
        continue;
      }
      // La stessa dipendenza fissata già usata per contare le pagine nella lettura.
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore -- URL Deno valido nel server, alias locale nei test frontend
      const { PDFDocument } = await import(/* @vite-ignore */ "https://esm.sh/pdf-lib@1.17.1");
      const pdf = await PDFDocument.load(f.bytes, { updateMetadata: false });
      const n = pdf.getPageCount();
      for (let i = 0; i < n; i++) {
        const originale = prima + i;
        if (!richieste.has(originale)) continue;
        const singola = await PDFDocument.create();
        const [pagina] = await singola.copyPages(pdf, [i]);
        singola.addPage(pagina);
        const bytes = await singola.save();
        parti.push({ type: "text", text: `Pagina ORIGINALE ${originale} di ${f.nome}. Conserva ${originale} nelle evidenze, non rinumerarla come pagina 1.` },
          await parteDocumentoDdt({ bytes, base64: bytesToBase64(bytes), mime: "application/pdf", fileName: `${f.nome}-pagina-${originale}.pdf` }));
      }
      prima += n;
    }
    // Una pagina riferita dal modello non può sparire senza dichiararlo: ricadi sull'originale completo.
    return parti.length / 2 === richieste.size ? parti : [];
  } catch {
    return [];
  }
}
