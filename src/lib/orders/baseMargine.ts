/**
 * La base del margine negli elenchi. v_ordine_marginalita dà contratto intero + varianti − costi
 * registrati finora: a lavori in corso è alto per forza. Dove l'avanzamento è già in pagina si
 * mostra accanto la stima sul lavoro fatto: contratto × avanzamento − gli stessi costi.
 */
export function maturatoMenoCosti(input: { contratto: number; costi: number; avanzamentoPct: number | null | undefined }): number | null {
  const { contratto, costi, avanzamentoPct } = input;
  // A zero le lavorazioni di solito non sono aggiornate; a cento i due numeri coincidono.
  if (avanzamentoPct == null || !(avanzamentoPct > 0 && avanzamentoPct < 100)) return null;
  if (!(contratto > 0) || !(costi > 0)) return null;
  return Math.round((contratto * avanzamentoPct / 100 - costi) * 100) / 100;
}

/** Frasi che dicono la base: qui perché tutti gli elenchi usino le stesse parole. */
export const TITOLO_CONTRATTO_MENO_COSTI = "Contratto (imponibile) meno i costi registrati finora. A lavori in corso non è il guadagno: mancano i costi ancora da sostenere.";
