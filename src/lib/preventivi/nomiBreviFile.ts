/** Dei file di un progetto si legge solo la parte che cambia: «VMN.02_E_A_PRG_009-A_00.pdf» diventa «009-A». */
export function nomiBreviFile(nomi: readonly string[]): string[] {
  const interi = nomi.map(nome => nome.replace(/\.[a-z0-9]{2,4}$/i, "") || nome);
  if (interi.length < 2) return interi;
  const pezzi = interi.map(nome => nome.split("_")), corto = Math.min(...pezzi.map(p => p.length));
  const uguali = (da: (p: string[]) => string | undefined) => pezzi.every(p => da(p) === da(pezzi[0]));
  let inizio = 0, fine = 0;
  while (inizio < corto - 1 && uguali(p => p[inizio])) inizio++;
  while (fine < corto - 1 - inizio && uguali(p => p.at(-1 - fine))) fine++;
  const brevi = pezzi.map(p => p.slice(inizio, p.length - fine).join("_"));
  return new Set(brevi).size === brevi.length ? brevi : interi;
}
