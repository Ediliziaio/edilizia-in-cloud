/**
 * Le note di un ordine d'acquisto come si leggono e si spediscono.
 *
 * L'ordine creato dai Materiali nasce nel database con «Generato da commessa dddd0000-0000-…»: il codice
 * interno, che arrivava al fornitore nell'email e nel PDF (23/12/2026). La commessa è già scritta sul
 * documento col suo numero, quindi quella frase non serve a nessuno e qui si toglie, anche dagli ordini
 * già fatti. L'ordine nato da un'offerta porta il titolo della richiesta: quando è quello proposto
 * dall'app («Richiesta d'offerta — O-0002») ripete il numero appena scritto, e si toglie anche lui.
 * Tutto il resto delle note resta com'è.
 */
const CODICE_INTERNO = /(^|\n| · )Generato da commessa [0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?=\n| · |\s*$)/gi;
const TITOLO_RIPETUTO = /^(Da richiesta d'offerta \S+) — Richiesta d'offerta — [^\n]*$/gm;

export const noteOrdine = (notes: string | null | undefined): string | null =>
  (notes ?? "").replace(CODICE_INTERNO, "").replace(TITOLO_RIPETUTO, "$1").replace(/^(?:\s|·)+/, "").trimEnd() || null;
