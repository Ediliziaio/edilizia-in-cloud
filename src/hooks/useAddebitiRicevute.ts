import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import type { MetodoAddebito, RataAddebito } from "@/lib/fatturazione/addebitiRicevute";

export function useAddebitiRicevute(companyId: string | undefined | null, metodo: MetodoAddebito | null, dal: string, al: string) {
  return useQuery({
    queryKey: ["fatture-ricevute-pagamento", "addebiti", companyId, metodo, dal, al],
    enabled: !!companyId && !!metodo && !!dal && !!al && dal <= al,
    queryFn: async () => {
      const rate = await tutteLePagine<RataAddebito>((from,to) => supabase.from("rate_fornitori")
        .select("fattura_ricevuta_id,scadenza,importo,stato")
        .eq("company_id",companyId!).eq("metodo",metodo!).neq("stato","stornata")
        .gte("scadenza",dal).lte("scadenza",al).order("id").range(from,to));
      const gruppi = new Map<string,RataAddebito[]>();
      for (const r of rate) {
        const id = r.fattura_ricevuta_id;
        if (id) gruppi.set(id,[...(gruppi.get(id) ?? []),r]);
      }
      return gruppi;
    },
  });
}
