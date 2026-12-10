import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import { preparaConfrontoArredi } from "./confrontoArredi";
import { anteprimaScenarioArredi } from "./anteprimaScenarioArredi";

type Scelte = Parameters<typeof preparaConfrontoArredi>[1];
const ansi = (v: string) => v.replace(/[–—−]/g, "-").replace(/[‘’]/g, "'").replace(/[^\x20-\x7E\xA0-\xFF]/g, "");

/** Le tre alternative sono preparate e renderizzate dal gestionale sulla stessa stanza. */
export async function confrontoArrediPdf(documento: Planimetria, scelte: Scelte & { versione: number }) {
  const alternative = preparaConfrontoArredi(documento, scelte);
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (const alternativa of alternative) {
    const piano = alternativa.documento.livelli.find(l => l.id === scelte.livelloId)!;
    const proposta = piano.proposte.find(p => p.id === scelte.propostaId)!;
    const locale = proposta.locali.find(l => l.id === scelte.localeId)!;
    const blob = await anteprimaScenarioArredi(alternativa, scelte, 1440);
    const image = await pdf.embedPng(new Uint8Array(await blob.arrayBuffer()));
    let page = pdf.addPage([841.89, 595.28]);
    const scrivi = (text: string, x: number, y: number, size = 9, forte = false) => page.drawText(ansi(text), {
      x, y, size, font: forte ? bold : font, color: rgb(.12, .23, .33), maxWidth: 782,
    });
    scrivi("Confronto arredi - " + locale.nome, 30, 563, 18, true);
    scrivi(alternativa.nome + " · Versione " + scelte.versione + " · " + piano.nome + " · " + proposta.nome, 30, 543, 11, true);
    scrivi("Proposta di arredo dal modello del gestionale. Finiture del progetto conservate.", 30, 527);
    page.drawImage(image, { x: 30, y: 135, width: 595, height: 372 });
    const righe = [
      "Arredi proposti",
      ...alternativa.aggiunti,
      ...alternativa.saltati.map(v => "Da completare: " + v),
      ...alternativa.avvisi,
    ];
    let y = 501;
    for (const [j, riga] of righe.entries()) {
      const parole = ansi(riga).split(/\s+/);
      let linea = "";
      for (const parola of parole) {
        if (font.widthOfTextAtSize((linea + " " + parola).trim(), 8) > 170 && linea) {
          scrivi(linea, 638, y, 8, j === 0); y -= 12; linea = "";
        }
        linea += (linea ? " " : "") + parola;
      }
      if (linea) { scrivi(linea, 638, y, 8, j === 0); y -= 12; }
      y -= 5;
      if (y < 115 && j < righe.length - 1) {
        page = pdf.addPage([841.89, 595.28]);
        scrivi("Dotazioni e verifiche - " + alternativa.nome, 30, 563, 16, true);
        y = 530;
      }
    }
    scrivi("Le alternative si riferiscono alla stessa geometria. Verificare ingombri, allacci e misure prima della posa.", 30, 58);

  }
  for (const [i, page] of pdf.getPages().entries()) {
    page.drawText("Edilizia in Cloud - Confronto delle proposte di arredo", { x: 30, y: 28, size: 8, font });
    page.drawText((i + 1) + " / " + pdf.getPageCount(), { x: 780, y: 28, size: 8, font });
  }
  return pdf.save();
}
