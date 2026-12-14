/** Una rettifica eseguita oggi non può spostare il termine di un mese chiuso. */
export function dataFotografia(
  mese: string,
  aggiornataIl: string | null | undefined,
): string | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mese) || !aggiornataIl) return null;
  const data = aggiornataIl.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || data < `${mese}-01`) return null;
  const [anno, numeroMese] = mese.split("-").map(Number);
  const fine = new Date(Date.UTC(anno, numeroMese, 0))
    .toISOString()
    .slice(0, 10);
  return data > fine ? fine : data;
}

/** Margini sui ricavi netti: gli apporti di capitale non entrano nel calcolo. */
export function marginiPeriodo(f: {
  ricaviPrevisti: number; costiPrevisti: number; ricaviStima: number; costiStima: number;
}) {
  const cent = (n: number) => Math.round(n*100);
  const ricavo = cent(f.ricaviStima);
  const budget = cent(f.ricaviPrevisti) - cent(f.costiPrevisti);
  const stima = ricavo - cent(f.costiStima);
  return {budget: budget/100, stima: stima/100, delta:(stima-budget)/100,
    percentuale: ricavo > 0 ? Math.round(stima*10000/ricavo)/100 : null};
}
