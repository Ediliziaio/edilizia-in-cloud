/**
 * «Da ricontrollare» (28/12/2026): un rapportino già approvato che un ALTRO ha corretto dopo, in qualcosa che sposta ore,
 * persone, quantità, mezzi, avanzamento o giorno. Non è uno stato nuovo e non riapre niente: il costo resta registrato, il
 * rendiconto già confermato non si tocca. Si ricava dallo storico delle correzioni; finisce quando qualcuno guarda e
 * preme «Ricontrollato», che aggiorna solo chi ha controllato e quando.
 */
export const CAMPI_SOSTANZIALI = ["data_lavoro", "ore_lavorate", "ore_straordinario", "presenze", "fasi_lavorate", "materiali_usati", "mezzi_usati", "percentuale_avanzamento"] as const;

export interface CorrezioneRapportino { rapportino_id: string; fatta_da: string | null; fatta_da_nome: string | null; fatta_il: string; dopo: unknown }
export interface Ricontrollo { da: string | null; il: string }

type Approvato = { id: string; stato?: string | null; approvato_da?: string | null; approvato_at?: string | null };

/** L'ultima correzione sostanziale fatta da un altro dopo l'approvazione, per rapportino. */
export function ricontrolli(righe: readonly Approvato[], correzioni: readonly CorrezioneRapportino[]): Map<string, Ricontrollo> {
  const approvati = new Map(righe.filter((r) => r.stato === "approvato" && r.approvato_at).map((r) => [r.id, r]));
  const esito = new Map<string, Ricontrollo>();
  for (const c of correzioni) {
    const r = approvati.get(c.rapportino_id);
    if (!r || Date.parse(c.fatta_il) <= Date.parse(r.approvato_at!) || (c.fatta_da && c.fatta_da === r.approvato_da)) continue;
    const campi = c.dopo && typeof c.dopo === "object" ? Object.keys(c.dopo) : [];
    if (!campi.some((k) => (CAMPI_SOSTANZIALI as readonly string[]).includes(k))) continue;
    const prima = esito.get(r.id);
    if (!prima || Date.parse(c.fatta_il) > Date.parse(prima.il)) esito.set(r.id, { da: c.fatta_da_nome, il: c.fatta_il });
  }
  return esito;
}
