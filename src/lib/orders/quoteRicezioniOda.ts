/** Calcola il lordo solo se l'IVA della quota è verificabile. */
export function lordoQuotaRicezione(netto: number, base: number | null, totale: number | null, righe: unknown): number | null {
  if (!Number.isFinite(netto) || netto < 0 || base == null || !Number.isFinite(base) || base <= 0 || totale == null || !Number.isFinite(totale) || totale < 0 || netto > base + 0.01) return null;
  if (Math.abs(netto - base) <= 0.01) return Math.round(totale * 100) / 100;
  if (!Array.isArray(righe) || righe.length === 0) return null;
  const aliquote = righe.map((r: unknown) => {
    if (!r || typeof r !== "object") return NaN;
    const valore = (r as Record<string, unknown>).aliquota_iva;
    if (valore == null || valore === "") return NaN;
    return Number(String(valore).replace(",", "."));
  });
  if (aliquote.some((n) => !Number.isFinite(n) || n < 0 || n > 100 || n !== aliquote[0])) return null;
  const fattore = 1 + aliquote[0] / 100;
  if (Math.abs(Math.round(base * fattore * 100) / 100 - totale) > 0.02) return null;
  return Math.round(netto * fattore * 100) / 100;
}
