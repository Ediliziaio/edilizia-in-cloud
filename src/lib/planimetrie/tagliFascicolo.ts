import type { StatoPianta } from "../../../shared/planimetrie/modello.ts";
import type { TaglioNominato } from "../../../shared/planimetrie/proiezioni.ts";

/** Raccoglie i tagli dell'ambito già selezionato, mantenendo distinti piani e ID locali.
 * undefined conserva il taglio automatico dei documenti precedenti; [] lo esclude esplicitamente.
 */
export function tagliPerFascicolo(piani: readonly { livello: { id: string; nome: string }; stato: Pick<StatoPianta, "sezioniProgetto"> }[]): TaglioNominato[] | undefined {
  if (!piani.some(p => p.stato.sezioniProgetto !== undefined)) return undefined;
  const multipiano = piani.length > 1;
  return piani.flatMap(p => (p.stato.sezioniProgetto ?? []).map(s => ({
    id: `${p.livello.id}:${s.id}`,
    nome: multipiano ? `${s.nome} · ${p.livello.nome}` : s.nome,
    taglio: structuredClone(s.taglio),
  })));
}
