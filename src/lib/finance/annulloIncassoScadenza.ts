type DaAnnullare = {
  direction: string;
  status: string;
  prima_nota_entry_id: string | null;
  cost_id: string | null;
  notes: string | null;
};

const registrataDaQui = (s: DaAnnullare) =>
  (s.status === "pagata" || s.status === "parziale")
    && !!s.prima_nota_entry_id
    && !s.cost_id
    && !(s.notes ?? "").includes("[DOC:");

/**
 * Si annulla da qui solo l'incasso registrato dallo scadenzario. La scadenza di una fattura
 * interna ([DOC:…]) si incassa e si annulla dalla fattura. Le stesse regole, e quelle che dal
 * browser non si vedono (un bonifico agganciato), le controlla annulla_incasso_scadenza.
 */
export function siAnnullaIncasso(s: DaAnnullare): boolean {
  return s.direction === "entrata" && registrataDaQui(s);
}

/**
 * Lo stesso per un pagamento segnato dallo scadenzario: stipendi, F24, Cassa Edile e scadenze scritte
 * a mano. Quello di un costo o di una fattura si toglie da lì. Il resto (banca, assegni, movimenti
 * divisi) lo controlla togli_pagamento_scadenza, che dice perché non si può.
 */
export function siTogliePagamento(s: DaAnnullare & { invoice_id: string | null; fattura_ricevuta_id?: string | null }): boolean {
  return s.direction === "uscita" && registrataDaQui(s) && !s.invoice_id && !s.fattura_ricevuta_id;
}
