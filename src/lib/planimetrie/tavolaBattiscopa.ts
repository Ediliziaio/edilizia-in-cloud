import { distanza, puntoInterno } from "../../../shared/planimetrie/geometria.ts";
import { segmentiBattiscopa, battiscopaEffettivo, MATERIALI_BATTISCOPA } from "../../../shared/planimetrie/battiscopa.ts";
import type { StatoPianta } from "../../../shared/planimetrie/modello.ts";

const ansi = (s: string) => s.replace(/[–—−]/g, "-").replace(/[‘’]/g, "'").replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
const numero = (v: number) => v.toLocaleString("it-IT", { maximumFractionDigits: 2 });

/** Dettaglio vettoriale dal medesimo tracciato che posa il battiscopa nel modello. */
export async function tavolaBattiscopa(stato: StatoPianta, titolo: string): Promise<Uint8Array | null> {
  const righe = stato.locali.flatMap(locale => {
    const segmenti = segmentiBattiscopa(locale, stato.muri, stato.aperture);
    return segmenti.length ? [{ locale, segmenti, metri: segmenti.reduce((n, s) => n + distanza(s.a, s.b), 0) / 100 }] : [];
  });
  if (!righe.length) return null;
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const normale = await pdf.embedFont(StandardFonts.Helvetica);
  const forte = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (let inizio = 0; inizio < righe.length; inizio += 8) {
    const pagina = pdf.addPage([841.89, 595.28]);
    const verde = rgb(.05, .43, .36), grigio = rgb(.4, .46, .51);
    const scrivi = (testo: string, x: number, y: number, size = 9, grassetto = false) =>
      pagina.drawText(ansi(testo), { x, y, size, font: grassetto ? forte : normale, color: grassetto ? verde : grigio });
    scrivi("Finiture e battiscopa", 30, 562, 18, true);
    scrivi(titolo, 30, 544);
    scrivi("Tratti verdi lungo le pareti, interrotti alle aperture a pavimento.", 30, 526);
    const punti = stato.muri.filter(m => m.stato !== "da_demolire").flatMap(m => [m.p1, m.p2]);
    if (!punti.length) return null;
    const minX = Math.min(...punti.map(p => p.x)), minY = Math.min(...punti.map(p => p.y));
    const larghezza = Math.max(...punti.map(p => p.x)) - minX;
    const altezza = Math.max(...punti.map(p => p.y)) - minY;
    const k = Math.min(470 / Math.max(1, larghezza), 450 / Math.max(1, altezza));
    const x = (v: number) => 30 + (470 - larghezza * k) / 2 + (v - minX) * k;
    const y = (v: number) => 58 + (450 - altezza * k) / 2 + (v - minY) * k;
    for (const m of stato.muri.filter(m => m.stato !== "da_demolire")) {
      pagina.drawLine({ start: { x: x(m.p1.x), y: y(m.p1.y) }, end: { x: x(m.p2.x), y: y(m.p2.y) },
        thickness: Math.max(.5, m.spessore * k), color: rgb(.85, .87, .89) });
    }
    let riga = 504;
    scrivi("Codice / ambiente", 520, riga, 10, true);
    scrivi("m disegnati", 744, riga, 9, true);
    riga -= 24;
    for (const [i, r] of righe.entries()) {
      const codice = "B" + (i + 1);
      for (const s of r.segmenti) pagina.drawLine({
        start: { x: x(s.a.x), y: y(s.a.y) }, end: { x: x(s.b.x), y: y(s.b.y) }, color: verde, thickness: 1.5,
      });
      const centro = puntoInterno(r.locale.contorno);
      if (centro) scrivi(codice, x(centro.x) - 6, y(centro.y), 10, true);
      if (i < inizio || i >= inizio + 8) continue;
      const nome = r.locale.nome.length > 29 ? r.locale.nome.slice(0, 28) + "..." : r.locale.nome;
      scrivi(codice + " - " + nome, 520, riga, 9, true);
      scrivi(numero(r.metri), 760, riga);
      const profilo = battiscopaEffettivo(r.locale);
      const materiale = profilo ? MATERIALI_BATTISCOPA[profilo.materiale].nome + (profilo.posa === "filomuro" ? " a filo" : "") : "";
      scrivi(materiale, 520, riga - 14, 8);
      scrivi("h " + numero(profilo?.altezza ?? 7) + " cm · sp. " + numero(profilo?.spessore ?? 1.2) + " cm", 520, riga - 27, 8);
      riga -= 48;
    }
    scrivi("Lunghezze geometriche nette dei tratti disegnati. Tagli, sfrido e pezzi speciali nel fabbisogno.", 30, 33, 8);
    scrivi("La scala e le misure seguono lo stato di verifica del progetto.", 30, 20, 8);
  }
  return pdf.save();
}
