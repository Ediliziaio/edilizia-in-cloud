import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import type { MetodoAddebito, RataAddebito } from "@/lib/fatturazione/addebitiRicevute";

export function useAddebitiRicevute(companyId: string | undefined | null, attivo: boolean, dal: string, al: string) {
  return useQuery({
    queryKey: ["fatture-ricevute-pagamento", "addebiti", companyId, dal, al],
    enabled: !!companyId && attivo && !!dal && !!al && dal <= al,
    queryFn: async () => {
      const rate = await tutteLePagine<RataAddebito & { metodo: string | null }>((from,to) => supabase.from("rate_fornitori")
        .select("metodo,fattura_ricevuta_id,scadenza,importo,stato")
        .eq("company_id",companyId!).in("metodo",["rid","carta"]).neq("stato","stornata")
        .gte("scadenza",dal).lte("scadenza",al).order("id").range(from,to));
      // Tutti e due i metodi insieme: il conteggio dell'altro si vede prima di cambiare.
      const gruppi: Record<MetodoAddebito, Map<string, RataAddebito[]>> = { rid: new Map(), carta: new Map() };
      for (const { metodo, ...r } of rate) {
        const id = r.fattura_ricevuta_id;
        const mappa = metodo === "rid" || metodo === "carta" ? gruppi[metodo] : null;
        if (id && mappa) mappa.set(id,[...(mappa.get(id) ?? []),r]);
      }
      return gruppi;
    },
  });
}
