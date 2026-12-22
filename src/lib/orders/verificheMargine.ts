const cent = (v: number) => Math.round(v * 100);

export function eccedenzaVenduto(contratto: number, importi: readonly number[]) {
  const totale = importi.reduce((s, v) => s + cent(v), 0);
  // Anche a contratto zero: fasi con un venduto e nessun contratto sono tutte da spiegare (22/12/2026).
  return Math.max(0, totale - Math.max(0, cent(contratto))) / 100;
}

/** Il riparto non è un ricavo aggiuntivo. Senza una base valida resta da confermare per intero. */
export function verificaRipartoFasi(contratto: number, importi: readonly number[]) {
  const totale = importi.reduce((s, v) => s + cent(v), 0);
  const eccesso = eccedenzaVenduto(contratto, importi);
  return {
    dichiarato: totale / 100,
    eccesso,
    daRipartire: eccesso > 0 ? cent(contratto) / 100 : Math.max(0, cent(contratto) - totale) / 100,
  };
}

export function oltreFine(data: string | null, fine: string | null) {
  return !!data && !!fine && data.slice(0, 10) > fine.slice(0, 10);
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
  return {
    eccessoFasi: eccedenzaVenduto(input.contratto, venduto),
    dopoFine: input.dateOrdini.filter(d => oltreFine(d, input.fine)).length,
    rischioDaImpegni: contratto > 0 && perdita > 0 && input.impegno != null &&
      perdita <= cent(input.impegno) ? input.impegno : 0,
  };
}
