import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import type { ContoUscita } from "@/lib/costi/contoUscita";

export function usePianoUscite(companyId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["piano-uscite-senza-fattura", companyId],
    enabled: enabled && !!companyId, staleTime: 60_000,
    queryFn: async () => {
      const azienda = await supabase.from("companies").select("contabilita_generale_attiva").eq("id", companyId).single();
      if (azienda.error) throw azienda.error;
      const conti = await tutteLePagine<ContoUscita>((from, to) => supabase.from("contabilita_conti")
        .select("id,codice,descrizione,codice_standard").eq("company_id", companyId)
        .eq("attivo", true).eq("movimentabile", true).eq("natura", "costo").order("codice").range(from, to));
      return { attiva: azienda.data.contabilita_generale_attiva, conti };
    },
  });
}
