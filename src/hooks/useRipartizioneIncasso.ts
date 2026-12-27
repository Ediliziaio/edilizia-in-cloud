import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { leggiDisponibilitaQuoteIncasso, verificaQuoteIncasso } from "@/lib/fatturazione/quoteIncasso";

/**
 * La ripartizione tra le commesse di un incasso: «Segna pagata» e il Registro incassi la chiedono allo stesso modo.
 * Una fattura di commessa si incassa solo quando le quote sono scelte e la loro somma torna.
 */
export function useRipartizioneIncasso(documentoId: string | null | undefined, centesimi: number) {
  const companyId = useEffectiveCompanyId();
  const [importi, setImporti] = useState<Record<string, string>>({});
  const disponibilita = useQuery({
    queryKey: ["quote-incasso-disponibili", companyId, documentoId],
    enabled: !!companyId && !!documentoId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("quote_incasso_commesse_disponibili" as never, {
        p_company: companyId,
        p_doc: documentoId,
      } as never);
      if (error) throw error;
      return leggiDisponibilitaQuoteIncasso(data);
    },
  });
  const configurazione = disponibilita.data;
  const scelte = configurazione?.richiedeQuote && !configurazione.daVerificare
    ? verificaQuoteIncasso(configurazione.commesse, importi, centesimi)
    : null;
  return {
    disponibilita,
    configurazione,
    centesimi,
    importi,
    setImporti,
    /** Le quote scelte; `undefined` se la fattura non ne chiede. */
    quote: scelte?.quote,
    pronta: !!configurazione &&
      (!configurazione.richiedeQuote || (!configurazione.daVerificare && !!scelte?.valido)),
  };
}

export type RipartizioneIncasso = ReturnType<typeof useRipartizioneIncasso>;
