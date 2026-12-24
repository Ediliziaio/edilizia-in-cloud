/**
 * «OdA ODA-2026-0061» diceva due volte la stessa cosa: la sigla si scrive solo se il numero non comincia
 * già così (i numeri dati dal programma ce l'hanno, quelli dei fornitori di solito no).
 */
export function conSigla(sigla: string, numero: string | null | undefined): string {
  const n = (numero ?? "").trim();
  if (!n) return sigla;
  return new RegExp(`^${sigla}(?!\\p{L})`, "iu").test(n) ? n : `${sigla} ${n}`;
}

/** Lo stesso nelle note già scritte dal programma: «Uscita U-2026-0002 · DDT DDT-2026-0001». */
export function senzaSiglaDoppia(testo: string): string {
  return testo.replace(/\b(DDT|ODA) (?=\1[-\s])/gi, "");
}
