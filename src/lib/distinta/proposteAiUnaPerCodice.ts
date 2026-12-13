/**
 * Due proposte dell'AI sullo stesso codice di prezzario si annullano a vicenda: `trovaScomposizione`
 * dà 1000 a entrambe, vede il pareggio e non ne sceglie nessuna. La voce resta allora «da scomporre»
 * proprio perché è stata proposta due volte — e premere di nuovo «Proponi con l'AI» peggiora le cose
 * e si paga un'altra volta. Qui ne resta una sola per codice: la più recente (09/12/2026).
 *
 * Le proposte senza codice non si toccano: lì il riconoscimento passa dalle parole chiave.
 */
export function proposteAiUnaPerCodice<T extends { codice_prezzario?: string | null; created_at?: string | null }>(
  proposte: T[],
): T[] {
  const perCodice = new Map<string, T>();
  const senzaCodice: T[] = [];
  for (const p of proposte) {
    const codice = (p.codice_prezzario ?? "").trim().toUpperCase();
    if (!codice) { senzaCodice.push(p); continue; }
    const gia = perCodice.get(codice);
    if (!gia || String(p.created_at ?? "") > String(gia.created_at ?? "")) perCodice.set(codice, p);
  }
  return [...perCodice.values(), ...senzaCodice];
}
