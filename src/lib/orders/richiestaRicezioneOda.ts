export type RichiestaPend = { id: string; contenuto: string };

export function leggiRichiestaRicezione(storage: Storage, chiave: string): RichiestaPend | null {
  const precedente = storage.getItem(chiave);
  if (!precedente) return null;
  let richiesta: RichiestaPend;
  try { richiesta = JSON.parse(precedente) as RichiestaPend; }
  catch { throw new Error("Ricezione precedente non verificabile: controlla l'ordine prima di riprovare."); }
  if (!richiesta.id || typeof richiesta.contenuto !== "string") throw new Error("Ricezione precedente non verificabile: controlla l'ordine prima di riprovare.");
  return richiesta;
}

/** Persistiamo prima dell'invio: se la rete cade, lo stesso tentativo usa lo stesso ID. */
export function preparaRichiestaRicezione(storage: Storage, chiave: string, contenuto: string, nuovoId: () => string): string {
  const richiesta = leggiRichiestaRicezione(storage, chiave);
  if (richiesta) {
    if (richiesta.contenuto !== contenuto) throw new Error("Una ricezione precedente non ha un esito confermato. Controlla l'ordine prima di cambiare i dati.");
    return richiesta.id;
  }
  const id = nuovoId();
  storage.setItem(chiave, JSON.stringify({ id, contenuto } satisfies RichiestaPend));
  return id;
}

export function completaRichiestaRicezione(storage: Storage, chiave: string, id: string): void {
  const value = storage.getItem(chiave);
  if (!value) return;
  try { if ((JSON.parse(value) as RichiestaPend).id === id) storage.removeItem(chiave); }
  catch { /* Conserva lo stato dubbio: non autorizza un secondo carico. */ }
}
