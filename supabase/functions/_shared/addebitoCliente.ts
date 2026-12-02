/**
 * I metodi di pagamento in cui a essere addebitato è il conto del CLIENTE, non accreditato il
 * nostro: RiBa, RID, SDD, domiciliazioni. Con questi l'IBAN che serve è quello del debitore —
 * è il dato che la banca chiede per presentare l'effetto — mentre con il bonifico è il nostro.
 *
 * Fino al 02/12/2026 l'editor mostrava i «Dettagli bancari» SOLO con MP05 (bonifico): scelta
 * «MP12 – RIBA», il campo IBAN spariva e non c'era posto dove scrivere quello del cliente, né
 * sulla fattura né nell'XML (il tracciato FatturaPA ha un unico <IBAN> per DettaglioPagamento).
 */
export const METODI_ADDEBITO_CLIENTE = ["MP09", "MP10", "MP11", "MP12", "MP16", "MP17", "MP19", "MP20", "MP21"] as const;

/** Vero se con questo metodo l'IBAN da indicare è quello del cliente addebitato. */
export const eAddebitoSulCliente = (codice: string | null | undefined): boolean =>
  METODI_ADDEBITO_CLIENTE.includes(String(codice ?? "") as (typeof METODI_ADDEBITO_CLIENTE)[number]);

/** L'etichetta dell'IBAN sul documento: cambia il significato, non solo la parola. */
export const etichettaIban = (codice: string | null | undefined): string =>
  eAddebitoSulCliente(codice) ? "IBAN di addebito" : "IBAN";
