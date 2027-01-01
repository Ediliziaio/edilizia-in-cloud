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

/** Costi e ordini provengono da letture distinte. Mai sottrarre una quota
 * finché il dettaglio degli acquisti non quadra con il totale della vista. */
export function costiRegistrati(costi: number, acquisti: number, riparto?: { impegno: number; registrato: number; rientri?: number }) {
  if (!riparto) return null;
  // La vista ha già dedotto i rientri. Li usiamo solo per il confronto.
  const { impegno, registrato, rientri = 0 } = riparto;
  if (![costi, acquisti, impegno, registrato, rientri].every(Number.isFinite) || impegno < 0 || rientri < 0 ||
    Math.round(acquisti * 100) !== Math.round(impegno * 100) + Math.round(registrato * 100) - Math.round(rientri * 100)) return null;
  const cent = Math.round(costi * 100) - Math.round(impegno * 100);
  return cent >= 0 ? cent / 100 : null;
}

export function controlloFase(previsto: number, coperto: number, progresso: number, incompleto: boolean, soglia: number) {
  if (incompleto || previsto <= 0 || coperto < 0 || progresso < 0 || progresso > 100 ||
    ![previsto, coperto, progresso, soglia].every(Number.isFinite)) return null;
  const spesaPct = coperto * 100 / previsto;
  return { residuo: Math.max(0, Math.round(previsto * 100) - Math.round(coperto * 100)) / 100,
    spesaPct, avviso: coperto > previsto || spesaPct - progresso >= soglia };
}
