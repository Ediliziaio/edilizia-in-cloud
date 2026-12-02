import { interventoDaCommessa, type Giornata } from "./giornata";
import { commessaOperativa, type CantiereOperativo } from "./assegnazioni";

/** Prepare only the current draft. Access assignments and actual hours are deliberately separate. */
export function preparaCantieri(giornata: Giornata, cantieri: CantiereOperativo[], persone: string[], assenti: Set<string>): Giornata {
  const ids = [...new Set(persone)];
  if (!cantieri.length || !ids.length) throw new Error("Seleziona cantieri e persone prima di programmare.");
  if (cantieri.some(c => !c.aperta)) throw new Error("Un cantiere selezionato non è operativo. Aggiorna l’elenco.");
  if (ids.some(id => assenti.has(id))) throw new Error("Una persona risulta assente nel giorno selezionato. Rivedi le persone prima di programmare.");
  const visti = new Set<string>();
  const interventi = [...giornata.interventi];
  for (const c of cantieri) {
    if (visti.has(c.id)) continue;
    visti.add(c.id);
    const indice = interventi.findIndex(i => i.tipo === "commessa" && i.orderId === c.id);
    if (indice < 0) interventi.push(interventoDaCommessa(commessaOperativa(c), { persone: ids, inizio: null, fine: null }));
    else interventi[indice] = { ...interventi[indice], persone: [...new Set([...interventi[indice].persone, ...ids])] };
  }
  return { ...giornata, interventi };
}
