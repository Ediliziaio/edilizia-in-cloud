const cent = (v: number) => Math.round(v * 100);

export function eccedenzaVenduto(contratto: number, importi: readonly number[]) {
  const totale = importi.reduce((s, v) => s + cent(v), 0);
  return contratto > 0 ? Math.max(0, totale - cent(contratto)) / 100 : 0;
}

/** Controlli di coerenza. Non modificano né i ricavi né i costi della commessa. */
export function verificheMargine(input: {
  contratto: number;
  costi: number;
  impegno: number | null;
  fasi: ReadonlyArray<{ importo_venduto?: number | null }>;
  fine: string | null;
  dateOrdini: readonly string[];
}) {
  const contratto = cent(input.contratto);
  const venduto = input.fasi.map(f => Math.max(0, f.importo_venduto ?? 0));
  const perdita = cent(input.costi) - contratto;
  const fine = input.fine?.slice(0, 10);
  return {
    eccessoFasi: eccedenzaVenduto(input.contratto, venduto),
    dopoFine: fine ? input.dateOrdini.filter(d => d.slice(0, 10) > fine).length : 0,
    rischioDaImpegni: contratto > 0 && perdita > 0 && input.impegno != null &&
      perdita <= cent(input.impegno) ? input.impegno : 0,
  };
}
