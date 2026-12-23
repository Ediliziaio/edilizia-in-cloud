// Quanto costa un intervento: ore, trasferta e materiale. Lo stesso conto nell'impianto e nella commessa.
export interface CostiIntervento {
  ore_effettive?: number | null; durata_ore?: number | null; costo_orario_applicato?: number | null;
  costo_trasferta?: number | null; costo_materiale?: number | null;
}
export const costoIntervento = (i: CostiIntervento): number =>
  Number(i.ore_effettive ?? i.durata_ore ?? 0) * Number(i.costo_orario_applicato ?? 0) + Number(i.costo_trasferta ?? 0) + Number(i.costo_materiale ?? 0);

/** La garanzia è costo puro: nessuno la paga, ma qualcuno la fa. */
export const costoGaranzia = (interventi: readonly (CostiIntervento & { a_pagamento?: boolean | null; motivo_gratuito?: string | null; status?: string | null })[]): number =>
  interventi.filter((i) => !i.a_pagamento && i.motivo_gratuito === "garanzia" && i.status !== "annullato").reduce((n, i) => n + costoIntervento(i), 0);
