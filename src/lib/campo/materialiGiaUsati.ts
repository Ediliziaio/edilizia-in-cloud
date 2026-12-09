/**
 * Quanto si è già usato di ogni materiale su una commessa, sommando i rapportini.
 *
 * Il rapportino dichiara i materiali un giorno alla volta e nessuno li somma: «30 pannelli» non dice
 * se sei a metà o se hai già sforato. Qui si fa il conto che mancava, con la stessa grammatica delle
 * lavorazioni — previsto, già usato, oggi, resta.
 *
 * Due regole, perché un numero sbagliato è peggio di nessun numero:
 * - si somma per IDENTITÀ (`chiaveMateriale`, nel modello condiviso col PDF), non per nome: due righe
 *   che si chiamano uguale su fasi diverse restano due cose diverse. Solo il materiale libero, che
 *   un'identità non ce l'ha, si somma per nome normalizzato;
 * - si somma solo ciò che è misurato nella STESSA unità. Sacchi e chili non si addizionano: se le
 *   unità divergono il totale non si mostra, e lo si dice.
 *
 * Modulo puro: niente React, niente Supabase. Lo prova `materialiGiaUsati.test.ts`.
 */

import { chiaveMateriale } from "../../../supabase/functions/genera-pdf-rapportino/model";

export interface RigaMaterialeUsato {
  order_item_id?: string | null;
  stock_item_id?: string | null;
  nome?: string | null;
  descrizione?: string | null;
  quantita?: number | null;
  unita?: string | null;
  unita_misura?: string | null;
}

export interface GiaUsato {
  /** Il totale dichiarato finora, nell'unità `unita`. Null quando le unità divergono: non si somma. */
  quantita: number | null;
  unita: string | null;
  /** In quanti rapportini compare: serve a dire «in 4 giornate» e a spiegare un totale che non torna. */
  giornate: number;
  /** Vero se le righe usano unità diverse fra loro: il totale non si può fare. */
  unitaDiscordi: boolean;
}

const testo = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const numero = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : Number(testo(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
const unitaDi = (r: RigaMaterialeUsato): string | null =>
  testo(r.unita).toLowerCase() || testo(r.unita_misura).toLowerCase() || null;

/**
 * L'identità di un materiale dichiarato. La stessa chiave la costruisce chi legge gli articoli della
 * commessa (`chiaveArticolo`), così le due parti si incontrano.
 */
export const chiaveMaterialeUsato = chiaveMateriale;

/** La chiave di un articolo della commessa o di una consegna, per incontrare quella del dichiarato. */
export function chiaveArticolo(a: { order_item_id?: string | null; id?: string | null; stock_item_id?: string | null; name?: string | null }): string {
  return chiaveMateriale(a) ?? "nome:";
}

/**
 * Somma i materiali di più rapportini. `righeDi` estrae le righe da un rapportino (è `materiali_usati`,
 * una colonna jsonb, quindi arriva come `unknown`).
 */
export function sommaMaterialiUsati(rapportini: ReadonlyArray<unknown>): Map<string, GiaUsato> {
  const totali = new Map<string, GiaUsato>();
  for (const rapportino of rapportini) {
    const righe = Array.isArray(rapportino) ? rapportino : [];
    // Dentro UNA giornata lo stesso materiale può comparire due volte: conta come una giornata sola.
    const viste = new Set<string>();
    for (const grezza of righe) {
      if (!grezza || typeof grezza !== "object") continue;
      const r = grezza as RigaMaterialeUsato;
      const chiave = chiaveMaterialeUsato(r);
      const q = numero(r.quantita);
      if (!chiave || q == null || q <= 0) continue;
      const u = unitaDi(r);
      const prima = totali.get(chiave);
      if (!prima) {
        totali.set(chiave, { quantita: q, unita: u, giornate: 1, unitaDiscordi: false });
        viste.add(chiave);
        continue;
      }
      if (!viste.has(chiave)) { prima.giornate += 1; viste.add(chiave); }
      // Unità diverse: il totale smette di esistere, ma la riga resta (si vede che qualcosa è stato usato).
      if (prima.unita !== u) {
        prima.unitaDiscordi = true;
        prima.quantita = null;
        continue;
      }
      if (prima.quantita != null) prima.quantita += q;
    }
  }
  return totali;
}

/** Quanto resta: previsto meno già usato meno quello che si sta dichiarando. Null se non si può dire. */
export function restaDelMateriale(previsto: number | null | undefined, gia: GiaUsato | undefined, oggi: number): number | null {
  if (previsto == null || !(previsto > 0)) return null;
  if (gia && gia.quantita == null) return null;
  // Il segno conta: NEGATIVO vuol dire sforato, e va detto. Prima qui c'era un Math.max(0, …) che
  // lo schiacciava a «restano 0» — cioè cancellava proprio la metà del confronto per cui il
  // previsto è stato messo accanto al dichiarato (09/12/2026).
  return previsto - (gia?.quantita ?? 0) - (Number.isFinite(oggi) && oggi > 0 ? oggi : 0);
}
