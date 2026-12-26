import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { prossimaRata, sintesiRicorrenze } from "@/lib/costi/ricorrenze";

export function useRicorrenzeCosti(
  companyId: string | undefined,
  enabled: boolean,
) {
  const oggi = format(new Date(), "yyyy-MM-dd");
  return useQuery({
    queryKey: ["costi-ricorrenti", companyId, oggi],
    enabled: !!companyId && enabled,
    staleTime: 60000,
    queryFn: async () => {
      const rows = await leggiTutteLeRighe((da, a, opzioniPagina) =>
        supabase
          .from("company_costs")
          .select(
            "id,name,amount,category,cost_type,recurrence,recurrence_auto,recurrence_end_date,due_date",
            opzioniPagina,
          )
          .eq("company_id", companyId!)
          .is("annullato_il", null)
          .neq("recurrence", "once")
          .order("amount", { ascending: false })
          .order("id")
          .range(da, a),
      );
      const voci = rows.map((c) => ({
        ...c,
        amount: Number(c.amount),
        prossima: prossimaRata(c, oggi),
      }));
      return { voci, ...sintesiRicorrenze(voci, oggi) };
    },
  });
}
