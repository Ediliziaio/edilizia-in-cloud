type Campi = Record<string, unknown>;
type Versione = { updated_at: string };
const contesto = ["status", "stage_id", "pipeline_id", "contact_id"];

// Un appunto aggiorna last_activity_at e quindi updated_at anche senza modificare
// la trattativa. Dopo un conflitto rileggiamo solo i valori da confrontare.
export async function salvaOpportunita(
  base: Campi,
  modifiche: Campi,
  scrivi: (versione: string) => Promise<Versione | null>,
  leggi: (colonne: string[]) => Promise<Campi | null>,
): Promise<Versione> {
  const precedente = base.updated_at;
  if (typeof precedente === "string" && precedente) {
    const esito = await scrivi(precedente);
    if (esito) return esito;
  }

  const campi = [...new Set([...contesto, ...Object.keys(modifiche)])];
  const attuale = await leggi(["updated_at", ...campi]);
  if (!attuale || typeof attuale.updated_at !== "string" || !attuale.updated_at ||
      attuale.updated_at === precedente) {
    throw new Error("Scheda non disponibile o non modificabile. Verifica i permessi.");
  }
  for (const campo of campi) {
    if (base[campo] === undefined || attuale[campo] === undefined ||
        JSON.stringify(base[campo]) !== JSON.stringify(attuale[campo])) {
      throw new Error("La trattativa è cambiata. Riaprila per confrontare le modifiche.");
    }
  }
  // Anche il secondo tentativo è condizionato. Non superare un'altra modifica concorrente.
  const esito = await scrivi(attuale.updated_at);
  if (!esito) throw new Error("Scheda aggiornata di nuovo o non più modificabile. Riaprila per verificare.");
  return esito;
}
