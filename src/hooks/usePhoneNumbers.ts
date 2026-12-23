import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useState } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { MessaggioPerUtente, motivoDelRifiuto, righeToccate } from "@/lib/impostazioni/erroriPerUtente";
import { leggiNumeroDisponibile, senzaSpazi, type NumeroDisponibile } from "@/lib/telefonia/numeri";

export function usePhoneNumbers(companyId: string | null) {
  return useQuery({
    queryKey: ["virtual-phone-numbers", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("virtual_phone_numbers")
        .select("*")
        .eq("company_id", companyId!)
        .eq("is_active", true)
        .order("purchased_at", { ascending: false });

      if (error) throw error;
      return data;
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

/**
 * Chiama il fornitore. I rifiuti scritti da noi (403: «Solo un amministratore…», «Acquisto bloccato…») si mostrano così
 * come sono; il resto è testo tecnico in inglese e diventa la frase della pagina.
 */
async function chiamaFornitore(azione: string, payload: Record<string, unknown>, companyId?: string | null) {
  const { data, error } = await supabase.functions.invoke("telnyx-proxy", { body: { action: azione, payload, ...(companyId ? { company_id: companyId } : {}) } });
  if (!error) return data;
  const risposta = (error as { context?: Response }).context;
  if (risposta?.status === 403) {
    const corpo = await risposta.json().catch((): null => null) as { error?: unknown } | null;
    if (typeof corpo?.error === "string") throw new MessaggioPerUtente(corpo.error);
  }
  throw error;
}

/** Nessuna risposta (rete, tempo scaduto): l'ordine può essere partito lo stesso, e il numero qui non comparirebbe. */
function esitoIncerto(errore: unknown): boolean {
  if (errore instanceof MessaggioPerUtente) return false;
  const status = (errore as { context?: { status?: unknown } } | null)?.context?.status;
  return typeof status !== "number" || [502, 503, 504, 546].includes(status);
}

export function useSearchAvailableNumbers() {
  const t = useT();
  const [results, setResults] = useState<NumeroDisponibile[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  /** `null` = la ricerca non è riuscita: non vuol dire «nessun numero». */
  const search = async (params: { country_code: string; prefix?: string }): Promise<NumeroDisponibile[] | null> => {
    setIsSearching(true);
    try {
      const data = await chiamaFornitore("list_available_numbers", {
        country_code: params.country_code,
        prefix: senzaSpazi(params.prefix).replace(/[^0-9]/g, ""),
        limit: 20,
      });
      const trovati = ((data as { numbers?: unknown[] } | null)?.numbers ?? [])
        .map(leggiNumeroDisponibile)
        .filter((n): n is NumeroDisponibile => n !== null);
      setResults(trovati);
      return trovati;
    } catch (errore) {
      toast.error(t(motivoDelRifiuto(errore, t("Non riesco a cercare i numeri. Riprova tra poco."))));
      return null;
    } finally {
      setIsSearching(false);
    }
  };

  return { results, isSearching, search, setResults };
}

export function usePurchaseNumber(companyId: string | null) {
  const t = useT();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ scelto, etichetta, paese }: { scelto: NumeroDisponibile; etichetta: string; paese: string }) => {
      // La colonna è in euro: un importo in dollari lì dentro sarebbe un prezzo falso.
      const costoEuro = scelto.costo?.valuta === "EUR" ? scelto.costo.importo : null;
      const ordine = await chiamaFornitore("buy_number", {
        phone_number: scelto.numero,
        monthly_cost: costoEuro ?? 0,
        label: etichetta || null,
      }, companyId).catch((errore: unknown) => {
        if (esitoIncerto(errore)) throw new MessaggioPerUtente(t("Non so se l'acquisto è riuscito: non ricomprare il numero, scrivi all'assistenza."));
        throw errore;
      }) as { order?: { phone_numbers?: Array<{ id?: string }> } } | null;

      const { error } = await supabase.from("virtual_phone_numbers").insert({
        company_id: companyId!,
        phone_number: scelto.numero,
        friendly_name: etichetta || null,
        telnyx_phone_id: ordine?.order?.phone_numbers?.[0]?.id || null,
        country_code: paese,
        number_type: scelto.tipo,
        capabilities: { sms: scelto.funzioni.includes("sms"), voice: scelto.funzioni.includes("voice") },
        monthly_cost_eur: costoEuro,
      });
      // Da qui il numero è già comprato e si paga: chi legge «errore» lo ricomprerebbe.
      if (error) {
        throw new MessaggioPerUtente(t("Il numero {numero} è stato comprato, ma non riesco a mostrarlo qui. Non ricomprarlo: scrivi all'assistenza.", { numero: scelto.numero }));
      }
    },
    onSuccess: () => toast.success(t("Numero acquistato")),
    onError: (errore) => toast.error(t(motivoDelRifiuto(errore, t("Non riesco ad acquistare il numero. Prima di riprovare, controlla che non sia già nell'elenco.")))),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["virtual-phone-numbers"] }),
  });
}

export function useReleaseNumber(companyId: string | null) {
  const t = useT();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: { id: string; telnyx_phone_id: string | null; idChiamateAi?: string[] }) => {
      // Senza il riferimento del fornitore si toglierebbe solo dall'elenco, e il canone continuerebbe.
      if (!params.telnyx_phone_id) throw new MessaggioPerUtente(t("Questo numero non si può disdire da qui: scrivi all'assistenza."));
      await chiamaFornitore("release_number", { phone_number_id: params.telnyx_phone_id });

      const { data, error } = await supabase
        .from("virtual_phone_numbers")
        .update({ is_active: false, released_at: new Date().toISOString() })
        .eq("id", params.id)
        .eq("company_id", companyId!)
        .select("id");
      let incompleto = !!error || righeToccate(data) === 0;
      // Il numero non c'è più: non deve restare «Attivo» fra quelli delle chiamate AI.
      if (params.idChiamateAi?.length) {
        const ai = await supabase.from("ai_phone_numbers_v2" as never).update({ attivo: false } as never)
          .eq("company_id", companyId!).in("id", params.idChiamateAi).select("id");
        incompleto ||= !!ai.error || righeToccate(ai.data) === 0;
      }
      if (incompleto) throw new MessaggioPerUtente(t("Il numero è stato disdetto, ma qui risulta ancora: scrivi all'assistenza."));
    },
    onSuccess: () => toast.success(t("Numero rilasciato")),
    onError: (errore) => toast.error(t(motivoDelRifiuto(errore, t("Non riesco a rilasciare il numero. Riprova o scrivi all'assistenza.")))),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["virtual-phone-numbers"] });
      queryClient.invalidateQueries({ queryKey: ["ai-phone-numbers-v2"] });
    },
  });
}
