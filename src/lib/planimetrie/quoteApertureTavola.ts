import { validaQuoteOcrVani } from "../../../shared/planimetrie/quoteOcr";
import type { GeometriaFoglio } from "../../components/planimetrie/editor/generazione";
import type { PlanText } from "../preventivi/planReading";
import type { AreaTavola } from "./tavolaTecnica";

export interface QuotaAperturaLetta {
  testo: string;
  zona: AreaTavola;
}

/** Le quote sovrapposte sono indizi da confrontare col simbolo sul disegno. */
export function quoteApertureTavola(righe: readonly PlanText[]): QuotaAperturaLetta[] {
  const testi = righe.filter(r => r.confidence >= 0.7 && r.bbox[2] > 0 && r.bbox[3] > 0);
  const numeri = testi.filter(r => /^\d{2,3}$/.test(r.text.trim()));
  const risultati: QuotaAperturaLetta[] = [];
  const aggiungi = (larghezza: string, altezza: string, a: PlanText, b: PlanText) => {
    if (+larghezza < 30 || +altezza < 30) return;
    const x = Math.min(a.bbox[0], b.bbox[0]), y = Math.min(a.bbox[1], b.bbox[1]);
    risultati.push({ testo: `${larghezza}/${altezza}`, zona: { x, y,
      larghezza: Math.max(a.bbox[0] + a.bbox[2], b.bbox[0] + b.bbox[2]) - x,
      altezza: Math.max(a.bbox[1] + a.bbox[3], b.bbox[1] + b.bbox[3]) - y } });
  };
  for (const r of testi) {
    const p = /^(\d{2,3})\s*[/×x]\s*(\d{2,3})$/.exec(r.text.trim());
    if (p) aggiungi(p[1], p[2], r, r);
  }
  const sotto = new Map<PlanText, PlanText[]>();
  const precedenti = new Map<PlanText, number>();
  for (const a of numeri) {
    const [x, y, w, h] = a.bbox;
    const vicini = numeri.filter(b => {
      const [bx, by, bw, bh] = b.bbox;
      return by > y + h * 0.65 && by <= y + 2.15 * h && bh >= 0.55 * h && bh <= 1.8 * h
        && Math.abs(bx + bw / 2 - x - w / 2) <= 0.33 * Math.min(w, bw);
    });
    sotto.set(a, vicini);
    for (const b of vicini) precedenti.set(b, (precedenti.get(b) ?? 0) + 1);
  }
  const incontrate = new Set<PlanText>();
  for (const [a, vicini] of sotto) {
    incontrate.add(a);
    const [b] = vicini;
    if (vicini.length !== 1 || sotto.get(b)?.length || precedenti.has(a) || precedenti.get(b) !== 1) continue;
    // Vision può leggere testo capovolto in ordine crescente dal basso verso l'alto.
    if (incontrate.has(b)) continue;
    aggiungi(a.text.trim(), b.text.trim(), a, b);
  }
  return risultati;
}

/** Vision può riconoscere numeri a 90° anche quando il ritaglio contiene testo orizzontale. */
export function quoteApertureOrtogonali(righe: readonly PlanText[], w: number, h: number) {
  const risultati: QuotaAperturaLetta[] = [];
  const verticali = righe.filter(({ text, bbox }) =>
    /^\d{2,3}$/.test(text.trim()) && bbox[3] * h >= 1.1 * bbox[2] * w);
  for (const verso of [1, -1]) {
    const ruotate = verticali.map(({ bbox: [x, y, w, h], ...riga }): PlanText => ({
      ...riga,
      bbox: verso > 0 ? [1 - y - h, x, h, w] : [y, 1 - x - w, h, w],
    }));
    for (const { testo, zona: z } of quoteApertureTavola(ruotate)) {
      risultati.push({ testo, zona: {
        x: verso > 0 ? z.y : 1 - z.y - z.altezza,
        y: verso > 0 ? 1 - z.x - z.larghezza : z.x,
        larghezza: z.altezza,
        altezza: z.larghezza,
      } });
    }
  }
  return risultati;
}

/** Collega letture sovrapposte soltanto quando concordano anche nella misura. */
export function unificaQuoteTavola(dirette: QuotaAperturaLetta[], ortogonali: QuotaAperturaLetta[] = []) {
  const vicine = (a: AreaTavola, b: AreaTavola) =>
    Math.abs(a.x + a.larghezza / 2 - b.x - b.larghezza / 2) <= Math.min(a.larghezza, b.larghezza) * 0.55
    && Math.abs(a.y + a.altezza / 2 - b.y - b.altezza / 2) <= Math.min(a.altezza, b.altezza) * 0.55;
  // Una lettura fuori asse completa i risultati nelle sole zone prive di letture frontali.
  const quote = [...dirette, ...ortogonali.filter(q => !dirette.some(d => vicine(q.zona, d.zona)))];
  return quote.filter((q, i) => !quote.some((v, j) =>
    vicine(q.zona, v.zona) && (v.testo !== q.testo || j < i)));
}

/** Riporta il centro della scritta OCR sull'immagine preparata per la lettura. */
export function posizionaQuoteOcr(quote: readonly QuotaAperturaLetta[], anteprima: GeometriaFoglio, inviata: GeometriaFoglio) {
  const a = anteprima.foglio, b = inviata.foglio;
  if (!a || !b || a.larghezza !== b.larghezza || a.altezza !== b.altezza) return [];
  return validaQuoteOcrVani(quote.flatMap(({ testo, zona }) => {
    const x = zona.x + zona.larghezza / 2;
    const y = zona.y + zona.altezza / 2;
    const px = x * anteprima.larghezza - a.x;
    const py = y * anteprima.altezza - a.y;
    if (px < 0 || px > a.larghezza || py < 0 || py > a.altezza) return [];
    return [{
      cm: testo,
      x: Math.round(1000 * (b.x + px) / inviata.larghezza),
      y: Math.round(1000 * (b.y + py) / inviata.altezza),
    }];
  }));
}
