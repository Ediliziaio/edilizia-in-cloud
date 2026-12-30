import { arrotondaDecimale } from "@/lib/computo/editorNativo";
/**
 * Dalla pianta al preventivo: i lavori del prima e dopo (lavoriDaPianta) diventano righe di un
 * preventivo nuovo, stanza per stanza. Il dialogo invia le righe alla funzione
 * planimetria_crea_preventivo che salva anche la testata e il collegamento.
 */
import type { GenereLavoro, RiepilogoLavori } from "./primaEDopo";

/** Prezzo unitario in euro. Non interpretare il punto decimale come separatore delle migliaia. */
export function leggiPrezzoEuro(testo: string): number | null {
  const v = testo.trim();
  if (!/^(?:\d{1,9}(?:[.,]\d{1,2})?|\d{1,3}(?:\.\d{3}){1,2},\d{1,2})$/.test(v)) return null;
  return Number(v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v);
}

export interface RigaProposta {
  chiave: string;
  gruppoId?: string;
  stanza: string;
  genere: GenereLavoro | "lavorazione";
  fase?: string;
  stimata?: boolean;
  nome: string;
  quantita: number;
  unita: "mq" | "ml" | "pz" | "mc" | "kg" | "l" | "a corpo";
  prezzo: number;
  /** Da dove viene il prezzo; un prezzo proposto da noi va confermato prima di mandare l'offerta. */
  fonte?: string;
  /** Arredi e cambi d'uso non hanno un prezzo: di serie restano fuori. */
  inclusa: boolean;
}

/** Le righe proposte, con la quantità a due decimali (come la colonna di quote_items). */
export function righeDaLavori(l: RiepilogoLavori): RigaProposta[] {
  return l.stanze.flatMap((s) => s.lavori.map((x, i): RigaProposta => ({
    chiave: `${s.stanza}:${i}`,
    stanza: s.stanza,
    genere: x.genere,
    nome: x.descrizione,
    quantita: arrotondaDecimale(x.quantita),
    unita: x.unita === "n" ? "pz" : x.unita,
    prezzo: x.prezzo ?? 0,
    ...(x.fonte ? { fonte: x.fonte } : {}),
    inclusa: x.prezzo != null && x.genere !== "uso",
  })));
}

/** Il payload di save_quote_items_atomic: una riga per lavoro, il nome con la stanza davanti. */
export function itemsPreventivo(righe: RigaProposta[], ivaPercento: number) {
  return righe.filter(inPreventivo).map((r, i) => {
    const opera = r.genere === "lavorazione" || r.genere === "posa" || r.genere === "demolizione" || r.genere === "costruzione" || r.genere === "serramenti";
    return {
      name: `${r.stanza} — ${r.nome}`.slice(0, 250),
      description: r.fase ? [r.stanza,r.fase,r.stimata ? "Quantità stimata" : ""].filter(Boolean).join(" · ") : `Dalla pianta: ${r.stanza}`,
      quantity: r.quantita,
      unit_price: arrotondaDecimale(r.prezzo),
      vat_rate: ivaPercento,
      unit_of_measure: r.unita,
      item_category: opera ? ("posa" as const) : ("prodotto" as const),
      item_type: opera ? "labor" : "product",
      tariffa_id: null as string | null,
      prezzo_acquisto: 0,
      sort_order: i,
    };
  });
}

const inPreventivo = (r: RigaProposta) => r.inclusa && Number.isFinite(r.quantita) && r.quantita > 0;

// Prima il prezzo salvato, poi l'importo di ogni riga, come nel preventivo.
export const importoRigaPianta = (r: RigaProposta) =>
  arrotondaDecimale(r.quantita * arrotondaDecimale(r.prezzo));

export const totaleRighe = (righe: RigaProposta[]) =>
  righe.filter(inPreventivo).reduce((t, r) => t + Math.round(importoRigaPianta(r) * 100), 0) / 100;

/** Identità distinta anche se due locali o due livelli hanno lo stesso nome. */
export function gruppiOfferta(righe: RigaProposta[]) {
  const gruppi = new Map<string, RigaProposta[]>();
  for (const r of righe) {
    const id = r.gruppoId ?? r.stanza;
    const gruppo = gruppi.get(id);
    if (gruppo) gruppo.push(r);
    else gruppi.set(id, [r]);
  }
  return Array.from(gruppi, ([id, voci]) => ({
    id, nome: voci[0].stanza, voci, totale: totaleRighe(voci),
    incluse: voci.filter(inPreventivo).length,
    mancanti: voci.filter(r => !(r.prezzo > 0)).length,
  }));
}
