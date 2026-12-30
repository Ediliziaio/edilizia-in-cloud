/** Matricole scritte a mano o lette col lettore: una per riga, o separate da virgola o punto e virgola. */
export const leggiMatricole = (testo: string | undefined): string[] =>
  String(testo ?? "").split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);

/** Come decide il server: un numero intero di pezzi e una matricola diversa per ognuno. */
export function matricoleGiuste(matricole: string[], quantita: number): boolean {
  return Number.isInteger(quantita) && matricole.length === quantita && new Set(matricole).size === quantita;
}
