import type { QueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";

// Le viste storiche non condividono tutte la radice "warehouse".
// Una sola scansione della cache anche per i carichi di molte righe.
export function aggiornaSaldi(cache: QueryClient, companyId: string, ids?: readonly string[]) {
  const articoli = ids && new Set(ids);
  const riguarda = (id: unknown) => !articoli || articoli.has(String(id));
  void cache.invalidateQueries({ predicate: ({ queryKey: [root, a, b, c] }) => {
    switch (root) {
      case queryKeys.warehouse.all[0]:
      case "warehouse-stock":
      case "warehouse-movements":
        return true;
      case "manual-adder-stock-listino":
      case "warehouse-lotti-list":
      case "warehouse-lotti-list-full":
      case "campo-materiali-cantiere":
      case "campo-warehouse-stock":
      case "oda-arrivo-articoli":
      case "warehouse-movements-registry":
        return a === companyId;
      case "wh": return a === "valorizzazione" && b === companyId;
      case "stock-articolo-quantita": return a === companyId && riguarda(b);
      case "stock-movements": return c === companyId && riguarda(a);
      case "stock-andamento-prezzo":
      case "stock-impegni-commesse":
      case "stock-lotti-articolo":
      case "stock-matricole-articolo":
        return riguarda(a);
      default: return false;
    }
  } });
}
