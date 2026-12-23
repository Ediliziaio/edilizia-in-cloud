/**
 * Tranche del pagamento diretto, al centesimo: gli stessi importi che la commessa ricava dal
 * contratto (rate_da_piano_preventivo nel database). L'ultima assorbe gli arrotondamenti e, se le
 * percentuali non fanno 100, anche la quota che manca; quelle a zero non si stampano.
 */
export interface TranchePagamento { label: string; pct: number; importo_eur: number }

const centesimi = (n: unknown): number => Math.max(0, Math.round((Number(n) || 0) * 100));

export function tranchePagamento(totale: number, tranche: ReadonlyArray<{ label?: string | null; pct?: number | null }>): TranchePagamento[] {
  const totaleCent = centesimi(totale);
  // Percentuali in centesimi di punto: conti tra interi, senza code binarie.
  const pct = tranche.map((t) => centesimi(t?.pct));
  if (!pct.length || totaleCent <= 0) return [];
  const altre = pct.slice(0, -1).reduce((s, p) => s + p, 0);
  if (Math.abs(altre + pct[pct.length - 1] - 10000) > 1 && altre < 10000) pct[pct.length - 1] = 10000 - altre;
  const righe = tranche.map((t, i) => ({ label: String(t?.label ?? "").trim() || `Rata ${i + 1}`, pct: pct[i] })).filter((r) => r.pct > 0);
  const fanno100 = Math.abs(righe.reduce((s, r) => s + r.pct, 0) - 10000) <= 1;
  let resto = totaleCent;
  return righe.map((r, i) => {
    const importo = fanno100 && i === righe.length - 1 ? resto : Math.round((totaleCent * r.pct) / 10000);
    resto -= importo;
    return { label: r.label, pct: r.pct / 100, importo_eur: importo / 100 };
  });
}
