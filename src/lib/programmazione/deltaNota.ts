// PostgreSQL conta punti di codice, non unità UTF-16. Il prefisso e il suffisso
// non devono mai spezzare un carattere supplementare.
export function deltaNota(prima: string, dopo: string) {
  if (prima.length < 512 || dopo.length < 512 || prima === dopo) return null;
  const a = Array.from(prima),
    b = Array.from(dopo);
  let testa = 0,
    coda = 0;
  const n = Math.min(a.length, b.length);
  while (testa < n && a[testa] === b[testa]) testa++;
  while (testa + coda < n && a[a.length - 1 - coda] === b[b.length - 1 - coda])
    coda++;
  if (testa + coda < 256) return null;
  return {
    p_inizio: testa,
    p_elimina: a.length - testa - coda,
    p_inserisci: b.slice(testa, b.length - coda).join(""),
  };
}
