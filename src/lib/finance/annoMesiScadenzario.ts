/** Negli intervalli su due anni la striscia parte dall'anno iniziale. */
export function annoMesiScadenzario(periodo: { from: string | null; to: string | null } | null, anno: string) {
  const data = periodo?.from || periodo?.to;
  if (data) return Number(data.slice(0, 4));
  return anno === "all" ? null : Number(anno);
}
