/**
 * Hook per la lettura dei log di invio SMS.
 * Fornisce lista log per campagna e statistiche aggregate.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSmsMarketingAccess } from "@/hooks/useSmsMarketingAccess";
import { useAuth } from "@/contexts/AuthContext";
import type { SmsLog, SmsStatsCampagna } from "@/types/sms-marketing";

const SMS_LOG_KEY = "sms-log";

export function useSmsLog(campagnaId: string | null) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const access = useSmsMarketingAccess();

  // ─── Log per campagna ────────────────────────────────────
  const { data: logs = [], isLoading, error } = useQuery({
    queryKey: [SMS_LOG_KEY, companyId, access.key, campagnaId],
    queryFn: async (): Promise<SmsLog[]> => {
      if (!companyId || !campagnaId) return [];
      if (access.positiveResults) {
        const { data, error } = await supabase.rpc("authorization_sms_campaign_receipts" as never, { _company: companyId, _campaign: campagnaId } as never);
        if (error) throw error;
        return ((data ?? []) as Omit<SmsLog, "telnyx_message_id">[]).map((row): SmsLog => ({ ...row, telnyx_message_id: null }));
      }
      const { data, error: queryError } = await supabase
        .from("sms_log")
        .select(
          "id, campagna_id, company_id, contatto_id, telefono, messaggio, stato, provider_message_id, provider_response, costo, telnyx_message_id, costo_cliente, errore_dettaglio, inviato_at, consegnato_at, created_at"
        )
        .eq("company_id", companyId)
        .eq("campagna_id", campagnaId)
        .order("created_at", { ascending: false });
      if (queryError) {
        console.error("[useSmsLog] getByCampagna:", queryError);
        throw new Error("Impossibile caricare i log. Riprova tra qualche secondo.");
      }
      return data ?? [];
    },
    enabled: !!companyId && !!campagnaId && access.results,
    staleTime: 30 * 1000,
  });

  // ─── Statistiche aggregate ───────────────────────────────
  const stats: SmsStatsCampagna = {
    inviati: (access.results ? logs : []).filter((l) => ["inviato", "consegnato"].includes(l.stato)).length,
    consegnati: (access.results ? logs : []).filter((l) => l.stato === "consegnato").length,
    errori: (access.results ? logs : []).filter((l) => l.stato === "fallito").length,
    tasso_consegna:
      (access.results ? logs : []).length > 0
        ? ((access.results ? logs : []).filter((l) => l.stato === "consegnato").length / (access.results ? logs : []).length) * 100
        : 0,
  };

  return {
    logs: access.results ? logs : [],
    stats,
    isLoading,
    error: error instanceof Error ? error.message : null,
  };
}
