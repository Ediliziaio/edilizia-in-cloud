import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** La parte maturata di ogni provvigione con una regola diversa da «subito»: da 0 a 1, per id. */
export function useProvvigioniMaturate(companyId?: string, orderId?: string, attiva = true) {
  const { data, isError } = useQuery({
    queryKey: ["provvigioni-maturate", companyId, orderId ?? null],
    enabled: !!companyId && attiva,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("provvigioni_maturate", { p_company: companyId!, ...(orderId ? { p_order: orderId } : {}) });
      if (error) throw error;
      return data ?? [];
    },
  });
  return useMemo(() => {
    const quote = new Map((data ?? []).map((r) => [r.id, Number(r.quota)]));
    return {
      nonLetta: isError,
      /** Senza regola, o «subito», è maturata tutta. `undefined`: non ancora letta. */
      quota: (riga: { id: string; quando_si_paga?: string | null }) =>
        !riga.quando_si_paga || riga.quando_si_paga === "contratto" ? 1 : quote.get(riga.id),
    };
  }, [data, isError]);
}
