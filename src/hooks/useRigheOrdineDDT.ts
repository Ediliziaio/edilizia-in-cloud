import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { queryKeys } from "@/lib/queryKeys";

// Il confronto DDT richiede solo i riferimenti e le quantità. La chiave
// dedicata non sostituisce le righe complete usate nella scheda dell'ordine.
export function useRigheOrdineDDT(companyId?: string, poId?: string | null) {
  return useQuery({
    queryKey: [...queryKeys.purchaseOrders.items(poId ?? null), "ddt", companyId],
    enabled: !!poId && !!companyId,
    queryFn: ({ signal }) => loadCatalogPages((from, to) => supabase
      .from("purchase_order_items")
      .select("id,description,sku,unit_of_measure,quantity,quantity_received,order_item_id")
      .eq("company_id", companyId!)
      .eq("purchase_order_id", poId!)
      .order("sort_order").order("id").range(from, to).abortSignal(signal)),
  });
}
