/** Il listino del contratto in corso di un committente, per le voci del preventivo classico (10/11/2026). */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { oggiInItalia } from "../../shared/silvio-commessa/date";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { listinoInVigore, type ListinoValidita } from "@/lib/listino/validitaListino";
import type { TariffaContratto } from "@/lib/preventivi/preventiviCommittente";

interface Listino {
  contratto: { id: string; nome: string } | null;
  tariffe: TariffaContratto[];
  avviso?: string;
}

/**
 * Il listino del contratto in corso del committente. Vuoto se il cliente non è un committente, se non ha
 * contratti o se chi guarda non ha il permesso sugli importi (la policy di appalto_tariffe non dà righe).
 */
export function useListinoCommittente(customerId: string | null | undefined, companyId: string | null | undefined) {
  const giorno = oggiInItalia();
  return useQuery({
    queryKey: ["preventivo-listino-committente", companyId, customerId, giorno],
    enabled: !!customerId && !!companyId,
    staleTime: 60_000,
    queryFn: async (): Promise<Listino> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const { data: profilo, error: erroreProfilo } = await db.from("profiles").select("customer_type").eq("id", customerId).eq("company_id", companyId).maybeSingle();
      if (erroreProfilo) throw erroreProfilo;
      if (profilo?.customer_type !== "appaltatore") return { contratto: null, tariffe: [] };
      const contratti = await loadCatalogPages<ListinoValidita & { id: string; nome: string }>((from, to) =>
        db.from("appalto_contratti").select("id, nome, valido_dal, valido_al, attivo")
          .eq("company_id", companyId).eq("committente_id", customerId)
          .order("valido_dal", { ascending: false }).order("id").range(from, to));
      const contratto = contratti.find(c => listinoInVigore(c, giorno));
      if (!contratto) return { contratto: null, tariffe: [], avviso: "Nessun contratto in vigore per il committente. Verifica i prezzi prima di inviare." };
      const righe = await loadCatalogPages<TariffaContratto & ListinoValidita>((from, to) =>
        db.from("appalto_tariffe")
          .select("id, tipo, codice, descrizione, unita_misura, prezzo_unitario, qualifica, note, attivo, valido_dal, valido_al")
          .eq("company_id", companyId).eq("contratto_id", contratto.id).eq("attivo", true)
          .order("ordine").order("descrizione").order("id").range(from, to));
      const tariffe = righe.filter(r => listinoInVigore(r, giorno));
      return { contratto: { id: contratto.id, nome: contratto.nome }, tariffe,
        avviso: tariffe.length ? undefined : "Nessuna tariffa del contratto disponibile per oggi. Verifica i prezzi." };
    },
  });
}
