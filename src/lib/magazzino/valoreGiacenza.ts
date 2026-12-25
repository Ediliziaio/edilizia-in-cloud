/**
 * Quanto vale una giacenza e se il prezzo è ancora provvisorio (dall'ordine, finché non arriva la fattura).
 * `costo` è null solo quando un costo non c'è: è l'unico caso in cui l'articolo non entra nel totale.
 */
export function valoreGiacenza(articolo: { unit_cost?: number | null; quantity?: number | null; prezzo_da_definire?: boolean | null }): {
  costo: number | null; valore: number | null; provvisorio: boolean;
} {
  const costo = Number(articolo.unit_cost ?? 0);
  if (articolo.prezzo_da_definire && !(costo > 0)) return { costo: null, valore: null, provvisorio: false };
  return { costo, valore: Math.round(costo * Number(articolo.quantity ?? 0) * 100) / 100, provvisorio: !!articolo.prezzo_da_definire };
}
