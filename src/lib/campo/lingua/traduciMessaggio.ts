type Traduci = (testo: string, valori?: Record<string, string | number>) => string;

/**
 * Traduce una frase già composta da un modulo puro («La percentuale della rata 2 va da 0 a 100.»): i numeri diventano
 * segnaposto ({n1}, {n2}…) e la frase si cerca nei dizionari una volta sola. In italiano torna identica.
 */
export function traduciMessaggio(messaggio: string, t: Traduci): string {
  const valori: Record<string, string> = {};
  let n = 0;
  const chiave = messaggio.replace(/\d+(?:[.,]\d+)*%?/g, (numero) => {
    n += 1;
    valori[`n${n}`] = numero;
    return `{n${n}}`;
  });
  return n ? t(chiave, valori) : t(messaggio);
}
