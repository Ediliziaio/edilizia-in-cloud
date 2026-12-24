import { quantitaResiduaDDT } from "./riepilogoConsegne";

/**
 * Quanto di una bolla è già stato confermato (23/12/2026).
 *
 * La conferma della consegna scrive le consegne, non lo stato in testata: quello resta «atteso» anche
 * a merce entrata tutta, e la bolla sembrava ancora da aspettare. Come vuole il piano del magazzino
 * lo stato si calcola: qui, con lo stesso conto di `ddt_stato_conferma`.
 *
 * `in_lettura` e `non_letto`: le conferme non si conoscono, e «Atteso» sarebbe un'invenzione.
 */
export type ArrivoBolla = "tutta" | "in_parte" | "in_lettura" | "non_letto" | null;

interface RigaDaContare {
  id: string;
  quantita: number | string | null;
  /** Le righe passate dalle procedure vecchie sono chiuse anche senza consegne. */
  movimento_id?: string | null;
  arrivo_registrato_il?: string | null;
}
interface ConsegnaDaContare {
  id: string;
  riga_id: string;
  tipo: string;
  quantita: number | string;
  consegna_origine_id?: string | null;
}

export function arrivoBolla(
  righe: ReadonlyArray<RigaDaContare>,
  consegne: ReadonlyArray<ConsegnaDaContare>,
  /**
   * Merce entrata in magazzino prima della bolla e poi collegata alle sue righe (`leggiQuoteRicezioni`).
   * `null` se non si è letta: allora lo stato si dice solo quando le consegne bastano a chiudere la bolla.
   */
  quote?: ReadonlyMap<string, number> | null,
): ArrivoBolla {
  const conMerce = righe.filter((r) => Number(r.quantita) > 0);
  if (!conMerce.length) return null;
  const rigaDi = new Map(consegne.map((c) => [c.id, c.riga_id]));
  let chiuse = 0;
  let iniziate = 0;
  for (const r of conMerce) {
    // Il reso di merce entrata con la stessa riga non chiude altra merce di quella riga.
    const fatta = consegne
      .filter((c) => c.riga_id === r.id && !(c.tipo === "reso" && !!c.consegna_origine_id && rigaDi.get(c.consegna_origine_id) === r.id))
      .reduce((s, c) => s + Number(c.quantita), quote?.get(r.id) ?? 0);
    const vecchia = !!r.movimento_id || (!!r.arrivo_registrato_il && fatta === 0);
    if (vecchia || quantitaResiduaDDT(Number(r.quantita), fatta) === 0) chiuse += 1;
    if (vecchia || fatta > 0) iniziate += 1;
  }
  if (chiuse === conMerce.length) return "tutta";
  if (quote === null) return "non_letto";
  return iniziate ? "in_parte" : null;
}

/** Lo stesso conto quando l'ha già fatto il database per tutte le bolle dell'azienda (`ddt_stato_conferma`). */
export function arrivoDaConferma(s: { righe: number; righe_aperte: number } | undefined, haConsegne = false): ArrivoBolla {
  if (!s?.righe) return null;
  if (s.righe_aperte === 0) return "tutta";
  return haConsegne || s.righe_aperte < s.righe ? "in_parte" : null;
}

/** Vale solo finché nessuno ha detto altro: «Verificata» e «Non conforme» restano quelle di chi le ha scritte. */
export const inAttesaDiArrivo = (stato: string | null | undefined) => stato === "atteso" || stato === "attesa";
