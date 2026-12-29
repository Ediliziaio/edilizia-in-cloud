/**
 * Come si cerca un articolo di magazzino (25/12/2026): ogni parola deve comparire da qualche parte fra nome,
 * descrizione, codice e barcode, in qualsiasi ordine e senza badare agli accenti. Prima si cercava la frase
 * intera: «rame 22» non trovava «Tubo in rame 22 mm» scritto con una parola in mezzo.
 */
export interface ArticoloCercabile {
  name: string;
  codiciFornitori?: readonly string[];
  description?: string | null;
  internal_code?: string | null;
  barcode?: string | null;
}

const semplice = (testo: string) => testo.toLocaleLowerCase("it").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Senza testo restituisce lo stesso elenco. Chi scrive (o legge col lettore) un codice esatto trova quell'articolo per primo. */
export function cercaArticoli<T extends ArticoloCercabile>(articoli: T[], testo: string): T[] {
  const cercato = semplice(testo).trim();
  if (!cercato) return articoli;
  const parole = cercato.split(/\s+/);
  const trovati = articoli.filter((a) => {
    const dove = semplice([a.name, a.description, a.internal_code, a.barcode, ...(a.codiciFornitori ?? [])].filter(Boolean).join(" "));
    return parole.every((p) => dove.includes(p));
  });
  const esatto = (a: T) => [a.internal_code, a.barcode, ...(a.codiciFornitori ?? [])].some((c) => !!c && semplice(c) === cercato);
  const primi = trovati.filter(esatto);
  return primi.length ? [...primi, ...trovati.filter((a) => !esatto(a))] : trovati;
}
