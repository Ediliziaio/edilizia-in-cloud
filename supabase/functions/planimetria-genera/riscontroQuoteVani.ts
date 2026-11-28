import { origineMisura } from "../../../shared/planimetrie/modello.ts";
import type { QuotaOcrVano } from "../../../shared/planimetrie/quoteOcr.ts";
import type { VerificaLettura } from "../../../shared/planimetrie/letturaTipi.ts";
import type { PiantaGenerata } from "./generazione.ts";

type Estremo = [number, number];

function distanzaDalVano(q: QuotaOcrVano, da: Estremo, a: Estremo, sx: number, sy: number) {
  const dx = (a[0] - da[0]) * sx, dy = (a[1] - da[1]) * sy;
  const x = (q.x - da[0]) * sx, y = (q.y - da[1]) * sy;
  const lunghezza2 = dx * dx + dy * dy;
  if (!lunghezza2) return Infinity;
  const t = Math.max(0, Math.min(1, (dx * x + dy * y) / lunghezza2));
  return Math.hypot(x - t * dx, y - t * dy);
}

/** Confronta le scritte con le aperture sopravvissute alla verifica visiva.
 * La vicinanza serve a indirizzare il controllo e non modifica la geometria. */
export function controlliQuoteVani(g: PiantaGenerata, quote: QuotaOcrVano[], larghezza?: number | null, altezza?: number | null): VerificaLettura[] {
  if (!quote.length) return [];
  const sorgenti = new Map((g.generazione.aperture_sorgente ?? [])
    .filter(s => s.sistema === "immagine").map(s => [s.id, s]));
  const vani = g.planimetria.livelli.flatMap(l => l.fatto.aperture.flatMap(apertura => {
    const s = sorgenti.get(apertura.id);
    return s ? [{ apertura, livelloId: l.id, da: s.da, a: s.a }] : [];
  }));
  const lato = Math.min(larghezza ?? 0, altezza ?? 0);
  // Coordinate 0–1000 sui due assi. Il 3,5% del lato corto è il raggio massimo
  // per proporre un collegamento; nei vani affollati lasciamo la scelta al tecnico.
  const sx = (larghezza ?? 0) / lato, sy = (altezza ?? 0) / lato;
  const candidati = quote.map(q => lato > 0 ? vani.filter(v => distanzaDalVano(q, v.da, v.a, sx, sy) <= 35) : []);
  const controlli: VerificaLettura[] = [];
  for (const [i, q] of quote.entries()) {
    const id = `ocr-vano-${i + 1}`;
    const [w, h] = q.cm.split("/").map(Number);
    // La foto archiviata è la stessa immagine preparata inviata al modello.
    const zoneFoto = [{ x: Math.max(0, Math.min(0.96, q.x / 1000 - 0.02)),
      y: Math.max(0, Math.min(0.96, q.y / 1000 - 0.02)), larghezza: 0.04, altezza: 0.04 }];
    const zona = `${Math.round(q.x / 10)}% da sinistra, ${Math.round(q.y / 10)}% dall’alto`;
    const scritta = `Quota ${w} × ${h} cm sulla tavola (${zona}).`;
    const [v] = candidati[i];
    if (candidati[i].length !== 1 || candidati.some((c, j) => j !== i && c.includes(v))) {
      controlli.push({ id, tipo: "quota", zoneFoto, descrizione: `${scritta} Verifica a quale porta o finestra appartiene confrontando il disegno con l’originale.` });
      continue;
    }
    for (const [campo, cm] of [["larghezza", w], ["altezza", h]] as const) {
      const disegnata = v.apertura[campo];
      const concorde = Math.abs(disegnata - cm) <= 0.5;
      if (concorde && origineMisura(v.apertura, campo) === "da_documento") continue;
      controlli.push({ id: `${id}-${campo}`, tipo: "quota", zoneFoto, descrizione: `${scritta} Controlla la ${campo} del vano vicino: sul disegno è ${Number(disegnata.toFixed(1))} cm.`,
        riferimento: { livelloId: v.livelloId, oggettoId: v.apertura.id, tipo: "apertura", campo },
        valoriLettiCm: [cm], esitoQuota: concorde ? "compatibile" : "discordante" });
    }
  }
  return controlli;
}
