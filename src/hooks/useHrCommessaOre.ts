import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { costiPersonale } from "@/lib/authorization/consultazioniAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { withClientTimeout } from "@/lib/query-timeout";
import { hrMonthBounds } from "@/lib/personale/laborReconciliation";
import { leggiConfrontoOre, limitaConfrontoOre } from "@/lib/personale/hrCommessaOre";

export function useHrCommessaOre(orderId: string, month: string, open: boolean) {
  const { effectiveCompany, user } = useAuth();
  const p = costiPersonale(usePermissions());
  const { start, end } = hrMonthBounds(month);
  const companyId = effectiveCompany?.id;
  const allowed = !p.isLoading && p.canViewPersone && p.canViewOrders && p.canViewGiornaleLavori;
  const rights = { costs: p.canViewCosts, amounts: p.canViewOrderAmounts, margins: p.canViewMargins };
  const query = useQuery({
    queryKey: ["hr-commessa-ore", orderId, companyId, user?.id, start, end, allowed, rights.costs, rights.amounts, rights.margins],
    enabled: !!companyId && !!user?.id && !!orderId && allowed && open,
    meta: { volatile: true }, staleTime: 30_000,
    queryFn: async ({ signal }) => {
      const { data, error } = await withClientTimeout(supabase.rpc("hr_confronto_ore_commessa" as never,
        { p_order_id: orderId, p_da: start, p_a: end } as never).abortSignal(signal), "Confronto delle ore", 15_000);
      if (error) throw error;
      return leggiConfrontoOre(data, { companyId: companyId!, orderId, start, end });
    },
  });
  return { ...query, allowed, rights, data: allowed && query.data ? limitaConfrontoOre(query.data, rights) : undefined };
}
