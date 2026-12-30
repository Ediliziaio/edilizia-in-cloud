import { campiPreventivoUfficio } from "@/lib/campiPreventivoUfficio";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { prefillDaPreventivo, preventivoNonVinto, type QuotePrefill } from "@/lib/preventivi/prefillPreventivo";

export {
  prefillDaPreventivo, righePreventivoPerCommessa, type QuotePrefill, type QuotePrefillClient,
} from "@/lib/preventivi/prefillPreventivo";

/**
 * useQuotePrefill — legge un preventivo (quotes + quote_items) e lo mappa in
 * dati pronti per precompilare la creazione commessa (/azienda/ordini/nuovo).
 * Il conto sta in `prefillDaPreventivo` (src/lib/preventivi/prefillPreventivo.ts),
 * lo stesso che usa il lettore del preventivo di Silvio.
 */
export function useQuotePrefill(quoteId: string | null | undefined) {
  return useQuery<QuotePrefill | null>({
    queryKey: ["quote-prefill", quoteId],
    enabled: !!quoteId,
    // Chiusa la pagina non resta in memoria: riaprendola dopo aver cambiato il preventivo si riportava la copia vecchia.
    gcTime: 0,
    // Non ancora vinto: si rilegge sempre, chi l'ha appena segnato vinto non deve restare fermo per un minuto.
    staleTime: (q) => (q.state.data && preventivoNonVinto(q.state.data.stato) ? 0 : 60_000),
    queryFn: async () => {
      if (!quoteId) return null;

      const { data: quote, error: qErr } = await supabase
        .from("quotes")
        .select(campiPreventivoUfficio)
        .eq("id", quoteId)
        .single();
      if (qErr) throw qErr;

      const { data: rows, error: iErr } = await supabase
        .from("quote_items")
        .select("*")
        .eq("quote_id", quoteId)
        .order("sort_order", { ascending: true });
      if (iErr) throw iErr;

      return prefillDaPreventivo(quote as Record<string, unknown>, (rows ?? []) as Array<Record<string, unknown>>);
    },
  });
}
