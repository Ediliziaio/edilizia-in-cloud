/**
 * Note per l'ufficio salvate al posto della fonte: le stime di Silvio («Stima AI indicativa, non prezzario
 * verificato…», le vecchie «Stima indicativa…») e il prezzo scritto a mano («Prezzo manuale dichiarato…»,
 * «Prezzo manuale di progetto», «Prezzo inserito manualmente»), il prezzo ripreso da un altro preventivo
 * («Storico preventivo…», col titolo o la descrizione di quel lavoro) e l'offerta di un fornitore.
 */
const NOTA_INTERNA = /^(?:Stima (?:AI )?indicativa|Prezzo manuale|Prezzo inserito manualmente|Prezzo aziendale dichiarato|Storico preventivo|Offerta fornitore dichiarata)\b/i;

/**
 * La fonte del prezzo da stampare sui documenti del cliente. Le note interne restano salvate sulla voce,
 * dove dicono quali prezzi confermare, ma non si stampano. Listini e prezzari escono come prima.
 */
export function fontePerCliente(fonte: string | null | undefined): string | null {
  const testo = fonte?.trim();
  return testo && !NOTA_INTERNA.test(testo) ? testo : null;
}
