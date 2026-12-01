import { useQuery } from "@tanstack/react-query";
import { documentiDb } from "@/lib/ddt/documentiPersistenti";

/** Quantità già entrate in magazzino e solo documentate da questa bolla. */
export function useQuoteRicezioniDDT(companyId: string, ddtId: string) {
  return useQuery<Array<{ riga_id: string; quantita: number }>>({
    queryKey: ["ddt-quote-ricezioni", companyId, ddtId],
    enabled: !!companyId && !!ddtId,
    retry: false,
    queryFn: async () => {
      const { data, error } = await documentiDb.rpc("ddt_ricezioni_documentali_riepilogo", { p_ddt: ddtId });
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error("Riepilogo ricezioni non disponibile");
      const ids = new Set<string>();
      return data.map((row: { riga_id?: unknown; quantita?: unknown }) => {
        const quantita = Number(row.quantita);
        if (typeof row.riga_id !== "string" || !row.riga_id || ids.has(row.riga_id) || row.quantita == null || !Number.isFinite(quantita) || quantita < 0) {
          throw new Error("Riepilogo ricezioni non valido");
        }
        ids.add(row.riga_id);
        return { riga_id: row.riga_id, quantita };
      });
    },
  });
}
