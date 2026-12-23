import { useQuery } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { oggiRoma } from "@/hooks/useOperai";
import { supabase } from "@/integrations/supabase/client";
import { rapportiniSenzaPresenza, type RapportinoFermo } from "@/lib/personale/rapportiniSenzaPresenza";
import { readAllPages } from "@/lib/personale/readAllPages";
import { spostaGiorno } from "@/lib/personale/timbrature";

const COLONNE = "id, data_lavoro, stato, role_type, presenze, ore_lavorate, ore_straordinario, order:orders!inner(deleted_at)";

/** I rapportini le cui ore non possono ancora diventare presenze: da approvare, oppure arrivati senza ore delle persone. */
export function useRapportiniSenzaPresenza(abilitato: boolean) {
  const companyId = useEffectiveCompanyId();
  const dal = spostaGiorno(oggiRoma(), -60);
  return useQuery({
    queryKey: ["regia-rapportini", companyId, dal],
    enabled: abilitato && !!companyId,
    staleTime: 60 * 1000,
    queryFn: async ({ signal }) => {
      // Niente commesse nel cestino: l'elenco che si apre non le mostra, e il conto deve tornare.
      const base = () => supabase.from("campo_rapportini").select(COLONNE).eq("company_id", companyId!).is("annullato_at", null).is("order.deleted_at", null);
      const [attesa, vuoti] = await Promise.all([
        readAllPages<RapportinoFermo>((da, a) => base().eq("stato", "inviato").order("data_lavoro").order("id").range(da, a).abortSignal(signal) as never),
        readAllPages<RapportinoFermo>((da, a) => base().eq("stato", "approvato").gte("data_lavoro", dal).or("ore_lavorate.is.null,ore_lavorate.eq.0")
          .order("data_lavoro").order("id").range(da, a).abortSignal(signal) as never),
      ]);
      return rapportiniSenzaPresenza([...attesa, ...vuoti]);
    },
  });
}
