export interface DepositiUsabili<D> {
  depositi: D[];
  /** Non è legato a nessun deposito dell'azienda: li usa tutti. */
  senzaAssegnazioni: boolean;
  /** L'azienda ha altri depositi attivi, che l'utente non può usare: il suo non è l'unico. */
  altriDepositi: boolean;
}

/**
 * Quali depositi può usare chi non amministra (23/12/2026).
 *
 * È la stessa regola che il server applica quando si scrive in magazzino,
 * `warehouse_location_allowed_v3` (20290823151200):
 *   · chi è legato a uno o più depositi dell'azienda usa solo quelli;
 *   · chi non è legato a nessuno li usa tutti.
 * Chi amministra non passa di qui: li usa tutti comunque.
 *
 * Prima l'elenco dell'app conteneva solo i depositi assegnati: chi non aveva
 * assegnazioni (cioè tutti, sulla piattaforma non ce n'era nessuna) poteva
 * scrivere in ogni deposito ma non ne vedeva neanche uno da scegliere.
 *
 * `depositi` deve contenere anche quelli DISATTIVATI: se uno è legato solo a un
 * deposito chiuso, l'assegnazione c'è e non deve ritrovarsi con tutti gli altri.
 * Il filtro sugli attivi viene dopo.
 */
export function depositiUsabili<D extends { id: string; is_active: boolean }>(opts: {
  /** Tutti i depositi dell'azienda, attivi e no. */
  depositi: readonly D[];
  /** I depositi delle assegnazioni attive dell'utente, anche di altre aziende. */
  assegnati: readonly string[];
  soloAttivi: boolean;
}): DepositiUsabili<D> {
  const legati = new Set(opts.assegnati);
  // Le assegnazioni in un'altra azienda non contano: qui non trovano il deposito.
  const suoi = opts.depositi.filter((d) => legati.has(d.id));
  const senzaAssegnazioni = suoi.length === 0;
  const usabili = senzaAssegnazioni ? [...opts.depositi] : suoi;
  return {
    depositi: opts.soloAttivi ? usabili.filter((d) => d.is_active) : usabili,
    senzaAssegnazioni,
    altriDepositi: !senzaAssegnazioni && opts.depositi.some((d) => d.is_active && !legati.has(d.id)),
  };
}
