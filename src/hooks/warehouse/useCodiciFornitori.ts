import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/personale/readAllPages";

export function useCodiciFornitori(companyId: string | undefined, enabled: boolean, stockId?: string) {
  return useQuery({
    queryKey: ["warehouse-codici", companyId, stockId],
    enabled: !!companyId && enabled,
    staleTime: 60_000,
    queryFn: ({ signal }) => readAllPages((from, to) => {
      const q = supabase.from("warehouse_supplier_codes").select("id,stock_id,supplier_id,code,origine,attivo,suppliers(name)")
        .eq("company_id", companyId!);
      if (stockId) q.eq("stock_id", stockId);
      return q.order("id").range(from, to).abortSignal(signal);
    }),
  });
}
