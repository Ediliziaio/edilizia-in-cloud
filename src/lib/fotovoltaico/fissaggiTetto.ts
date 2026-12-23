/**
 * I materiali di fissaggio contati dal disegno: file di pannelli, binari, ganci e
 * morsetti. Regole di posa comuni sulle falde (due binari per fila, un appoggio ogni
 * 1,2 m al massimo): è una base per l'ordine, il passo vero lo dà la scheda del
 * sistema di fissaggio scelto.
 */
import { dimensioniModulo, type DisegnoCommercialeFv } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";

export type MaterialeFissaggio = {
  id: "binari" | "giunti" | "appoggi" | "terminali" | "centrali" | "supporti";
  quantita: number;
  unita: "m" | "pz";
};
export type FilaPannelli = { pannelli: number; lunghezza: number };

/** Distanza massima fra gli appoggi, sporgenza del binario a ogni capo e lunghezza di una barra, in metri. */
export const PASSO_APPOGGI_M = 1.2;
const SPORGENZA_M = .1;
export const BARRA_M = 4.2;

/** Pannelli affiancati: stessa falda, stesso verso, stessa rotazione, separati solo dal distacco di posa. */
export function filePannelli(piano: DisegnoCommercialeFv): FilaPannelli[] {
  const gruppi = new Map<string, Array<{ u: number; v: number; w: number }>>();
  for (const p of piano.pannelli) {
    if (p.supporto) continue;
    const { w, h } = dimensioniModulo(p, piano.modulo), a = (p.rotazione ?? 0) * Math.PI / 180;
    const cx = p.x + w / 2, cy = p.y + h / 2;
    const chiave = [p.faldaId, p.orizzontale, Math.round((p.rotazione ?? 0) * 10)].join("|");
    // `u` corre lungo la fila, `v` la attraversa: vale anche per i gruppi ruotati.
    gruppi.set(chiave, [...(gruppi.get(chiave) ?? []), { u: cx * Math.cos(a) + cy * Math.sin(a), v: cy * Math.cos(a) - cx * Math.sin(a), w }]);
  }
  const file: FilaPannelli[] = [];
  for (const gruppo of gruppi.values()) {
    const righe: Array<typeof gruppo> = [];
    for (const q of [...gruppo].sort((a, b) => a.v - b.v)) {
      const riga = righe.find((r) => Math.abs(r[0].v - q.v) < .06);
      if (riga) riga.push(q);
      else righe.push([q]);
    }
    for (const riga of righe) {
      riga.sort((a, b) => a.u - b.u);
      let inizio = 0;
      riga.forEach((q, i) => {
        const dopo = riga[i + 1];
        if (dopo && dopo.u - q.u <= q.w + piano.spazioModuli + .15) return;
        file.push({ pannelli: i - inizio + 1, lunghezza: q.u - riga[inizio].u + q.w });
        inizio = i + 1;
      });
    }
  }
  return file;
}

export function materialiFissaggio(piano: DisegnoCommercialeFv): MaterialeFissaggio[] {
  const supporti = piano.pannelli.filter((p) => p.supporto).length;
  const file = filePannelli(piano);
  const binari = file.map((f) => f.lunghezza + 2 * SPORGENZA_M);
  const somma = (f: (v: number) => number) => binari.reduce((t, l) => t + 2 * f(l), 0);
  return ([
    { id: "supporti", quantita: supporti, unita: "pz" },
    { id: "binari", quantita: Math.ceil(somma((l) => l)), unita: "m" },
    { id: "giunti", quantita: somma((l) => Math.ceil(l / BARRA_M - 1e-9) - 1), unita: "pz" },
    { id: "appoggi", quantita: somma((l) => Math.ceil((l - .4) / PASSO_APPOGGI_M - 1e-9) + 1), unita: "pz" },
    { id: "terminali", quantita: file.length * 4, unita: "pz" },
    { id: "centrali", quantita: file.reduce((t, f) => t + 2 * (f.pannelli - 1), 0), unita: "pz" },
  ] satisfies MaterialeFissaggio[]).filter((m) => m.quantita > 0);
}

export type RigaExtraFv = { uid?: string; listino_id: string | null; descrizione: string; quantita: number; prezzo_vendita: number; unita_misura?: string; prezzo_acquisto: number | null };
/** Le righe nate dal disegno si riconoscono da qui: si aggiornano senza toccare le altre. */
export const UID_FISSAGGI = "fv-fissaggi-";
export const NOMI_FISSAGGIO: Record<MaterialeFissaggio["id"], string> = {
  supporti: "Supporti inclinati per tetto piano",
  binari: "Binari in alluminio",
  giunti: "Giunti per binari",
  appoggi: "Ganci o staffe da tetto",
  terminali: "Morsetti terminali",
  centrali: "Morsetti centrali",
};
export const righeFissaggio = (materiali: MaterialeFissaggio[]) => materiali.map((m): RigaExtraFv => ({
  uid: UID_FISSAGGI + m.id, listino_id: null, descrizione: NOMI_FISSAGGIO[m.id], quantita: m.quantita, prezzo_vendita: 0, unita_misura: m.unita, prezzo_acquisto: null,
}));
