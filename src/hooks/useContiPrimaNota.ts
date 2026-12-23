import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { leggiPianoDeiConti } from "@/lib/contabilita/leggiConti";
import { mappaContiPrimaNota, type ContoPrimaNota } from "@/lib/contabilita/contiPrimaNota";
export { contiDiLiquidita } from "@/lib/contabilita/contiPrimaNota";
export type { ContoPrimaNota } from "@/lib/contabilita/contiPrimaNota";

export function useContiPrimaNota(companyId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["prima-nota-conti", companyId, "tipi-v3"], enabled: enabled && !!companyId,
    queryFn: async (): Promise<ContoPrimaNota[]> => {
      const [banche, piano] = await Promise.all([
        supabase.from("bank_accounts_operativi").select("id,display_name,account_name,iban,currency,connection_id,is_manual")
          .eq("company_id", companyId!).eq("is_active", true).order("created_at"),
        leggiPianoDeiConti(companyId!),
      ]);
      if (banche.error) throw banche.error;
      return mappaContiPrimaNota(banche.data ?? [], piano);
    }, staleTime: 30_000,
  });
}
