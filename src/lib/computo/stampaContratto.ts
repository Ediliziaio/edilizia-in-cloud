import type { jsPDF } from "jspdf";
import type { Tratto } from "./testoContratto";

const FAMIGLIE_CON_CORSIVO = ["helvetica", "times", "courier"];
/** Carattere e misura di ogni tratto: `base` ha già scelto corpo e colore. */
export function pennaContratto(doc: jsPDF, famiglia: string, base: () => void) {
  const prepara = (x: Tratto) => { base(); if (x.b || x.i) doc.setFont(famiglia, x.b && x.i ? "bolditalic" : x.b ? "bold" : "italic"); };
  const misura = (x: Tratto) => {
    prepara(x);
    // `getTextWidth` toglie la crenatura, che però il PDF non applica: su una riga lunga il pezzo dopo si sovrapponeva.
    return doc.getStringUnitWidth(x.t, { doKerning: false } as never) * doc.getFontSize() / doc.internal.scaleFactor;
  };
  const scrivi = (riga: Tratto[], x: number, y: number) => {
    for (const parte of riga) {
      const w = misura(parte);
      // I caratteri caricati dall'azienda non hanno il corsivo: si inclina il testo.
      const inclina = 0.2, daFondo = doc.internal.pageSize.getHeight() - y;
      const opzioni = parte.i && !FAMIGLIE_CON_CORSIVO.includes(famiglia) ? { angle: doc.Matrix(1, 0, inclina, 1, -inclina * daFondo, 0) as unknown as number } : undefined;
      // Parola per parola: le larghezze di jsPDF sono arrotondate e su una riga lunga l'errore mangiava lo spazio dopo.
      for (const m of parte.t.matchAll(/\S+\s*/g)) doc.text(m[0], x + (m.index ? misura({ ...parte, t: parte.t.slice(0, m.index) }) : 0), y, opzioni);
      if (parte.u) { doc.setDrawColor(doc.getTextColor()); doc.setLineWidth(0.5); doc.line(x, y + 1.6, x + w, y + 1.6); }
      x += w;
    }
  };
  return { misura, scrivi };
}
