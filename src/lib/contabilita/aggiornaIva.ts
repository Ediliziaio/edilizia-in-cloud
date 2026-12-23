import type { QueryClient } from "@tanstack/react-query";

/**
 * Quello che va riletto quando cambia un dato dell'IVA (data di ricezione, detraibilità, codici, impostazioni, LIPE,
 * F24): la stima di ogni periodo, i riepiloghi per registro e il percorso guidato. Ogni pagina ne rinfrescava solo un
 * pezzo, e il percorso diceva ancora «0 periodi confermati» o «44 fatture senza data» dopo averle sistemate.
 */
export const aggiornaIva = (qc: QueryClient, companyId: string | null | undefined): Promise<void[]> => Promise.all(
  [["liquidazioni-iva"], ["liquidazione-righi"], ["iva-riepilogo-registri"], ["contabilita-generale", companyId, "controllo-iva"]]
    .map((queryKey) => qc.invalidateQueries({ queryKey })));
