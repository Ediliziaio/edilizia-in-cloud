import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ADMIN_REVENUE_COMPANY_SELECT, applyPlanPriceOverride, getCompanyMonthlyRevenue, isRevenueEligibleCompany, type AdminRevenueCompanyLike } from "@/lib/adminRevenue";

/** Il canone mensile pagato davvero da ogni azienda, con la stessa regola di Fatturato: 0 per omaggi, prove e piani gratuiti. */
export function useCanoniAziende(enabled: boolean) {
  return useQuery({
    queryKey: ["admin-canoni-aziende"],
    enabled,
    staleTime: 5 * 60_000,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.from("companies").select(ADMIN_REVENUE_COMPANY_SELECT).is("deleted_at", null);
      if (error) throw error;
      const aziende = (data ?? []) as unknown as (AdminRevenueCompanyLike & { id: string })[];
      return new Map(applyPlanPriceOverride(aziende).map((a) => [a.id, isRevenueEligibleCompany(a) ? getCompanyMonthlyRevenue(a) : 0] as const));
    },
  });
}
