/**
 * Il prezzo di una voce del listino scritto a mano sul preventivo: una finestra o un suo complemento.
 *
 * Misure, varianti, posa e quantità ricalcolano il prezzo dal listino: un prezzo concordato col cliente deve invece restare.
 * Il segno sta fra le scelte della riga con una chiave di servizio, come `__colore_interno` (coloriDentroFuori): chi legge le
 * varianti la ignora, e copie e revisioni del preventivo se la portano dietro. Il segno È il prezzo scritto e vale solo
 * finché coincide con quello della riga: se Silvio o un'importazione riscrivono il prezzo, la riga torna a seguire il listino.
 */
import type { SrSerramentoRow } from "@/types/serramenti";

type Scelte = Record<string, string>;

const SEGNO = "__prezzo_a_mano";

export const arrotondaPrezzo = (prezzo: number) => Number(prezzo.toFixed(2));

/** Le varianti vere, senza il segno. */
export function scelteDellaRiga(valori: Scelte | null | undefined): Scelte {
  const scelte = { ...(valori ?? {}) };
  delete scelte[SEGNO];
  return scelte;
}

/** Le scelte col prezzo scritto a mano; `null` toglie il segno e il prezzo torna del listino. */
export function segnaPrezzoAMano(valori: Scelte | null | undefined, prezzo: number | null): Scelte {
  const scelte = scelteDellaRiga(valori);
  return prezzo === null ? scelte : { ...scelte, [SEGNO]: String(arrotondaPrezzo(prezzo)) };
}

export function haPrezzoAMano(riga: { prezzo_unitario: number | null; valori_assi: Scelte | null }): boolean {
  const scritto = riga.valori_assi?.[SEGNO];
  return scritto !== undefined && riga.prezzo_unitario != null && Number(scritto) === arrotondaPrezzo(Number(riga.prezzo_unitario));
}

/** Le varianti cambiano davvero: scrivere un prezzo tocca solo il segno. */
export function cambiaLeScelte(prima: Scelte | null | undefined, dopo: Scelte | null | undefined): boolean {
  const a = scelteDellaRiga(prima);
  const b = scelteDellaRiga(dopo);
  const codici = Object.keys(b);
  return codici.length !== Object.keys(a).length || codici.some((codice) => a[codice] !== b[codice]);
}

/** Una fornitura già configurata dal listino: misure, varianti, colori e disegno sono fermi; quantità, posa e prezzo no. */
export function toccaLaFornitura(
  riga: Pick<SrSerramentoRow, "larghezza_mm" | "altezza_mm" | "valori_assi">,
  patch: Partial<SrSerramentoRow>,
): boolean {
  return (patch.larghezza_mm !== undefined && patch.larghezza_mm !== riga.larghezza_mm)
    || (patch.altezza_mm !== undefined && patch.altezza_mm !== riga.altezza_mm)
    || (patch.valori_assi !== undefined && cambiaLeScelte(riga.valori_assi, patch.valori_assi))
    || patch.scelte_assi !== undefined || patch.disegno_config !== undefined
    || patch.colore_interno !== undefined || patch.colore_esterno !== undefined;
}
