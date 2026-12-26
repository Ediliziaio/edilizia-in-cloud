/**
 * La base del margine di v_ordine_marginalita, detta a chi legge (Silvio, WhatsApp, MCP):
 * contratto intero + varianti approvate − costi registrati FINORA. A lavori in corso i costi sono
 * a metà e il ricavo è intero: il numero è alto per forza e non è il guadagno sul lavoro fatto.
 */
export const BASE_MARGINE =
  "Contratto intero più lavori extra approvati, meno i costi registrati finora. A lavori in corso NON è il guadagno: " +
  "mancano i costi ancora da sostenere. Presentalo come «contratto meno costi registrati», non come margine maturato o finale.";

interface RigaEconomica {
  preventivo_totale?: unknown;
  consuntivo?: unknown;
  margine?: unknown;
}
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Una percentuale ha senso solo con un contratto e con costi: senza costi sarebbe un finto 100%. */
export const margineValutabile = (r: RigaEconomica) => n(r.preventivo_totale) > 0 && n(r.consuntivo) > 0;

/**
 * Media ponderata sulle sole valutabili, con il numero di quelle rimaste fuori.
 * Un valore null è un dato che chi chiede non può leggere: non è una commessa senza contratto.
 */
export function senzaVuote(tutte: readonly RigaEconomica[]) {
  const righe = tutte.filter((r) => r.preventivo_totale != null && r.consuntivo != null);
  const buone = righe.filter(margineValutabile);
  const senzaContratto = righe.filter((r) => n(r.preventivo_totale) <= 0).length;
  const ricavi = buone.reduce((s, r) => s + n(r.preventivo_totale), 0);
  const margine = buone.reduce((s, r) => s + n(r.margine), 0);
  return {
    valutabili: buone.length,
    senza_costi: righe.length - buone.length - senzaContratto,
    senza_contratto: senzaContratto,
    non_leggibili: tutte.length - righe.length,
    margine_medio_perc: ricavi > 0 ? Math.round((margine / ricavi) * 1000) / 10 : null,
  };
}
