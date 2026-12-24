/**
 * useAdsNotifications — bridge realtime su eventi rilevanti per il modulo Ads.
 *
 * Eventi sottoscritti:
 *   • ad_spend_guard UPDATE → last_autopause_at cambia → toast "Campagna pausata"
 *
 * Usa Supabase realtime channels. Idempotente: cancella la subscription
 * al cleanup del componente che lo monta.
 */

import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export function useAdsNotifications(companyId: string | undefined) {
  const qc = useQueryClient();
  const lastAutopauseRef = useRef<string | null>(null);

  useEffect(() => {
    if (!companyId) return;

    // Channel per ad_spend_guard
    const guardChannel = supabase
      .channel(`ads-spend-guard-${companyId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "ad_spend_guard",
          filter: `company_id=eq.${companyId}`,
        },
        (payload) => {
          const newRow = payload.new as {
            last_autopause_at: string | null;
            last_autopause_reason: string | null;
          };
          // Solo per una pausa appena avvenuta: ogni altra modifica del guardiano (un tetto, una
          // soglia) porta con sé la data di quella vecchia.
          if (
            newRow.last_autopause_at &&
            Date.now() - Date.parse(newRow.last_autopause_at) < 15 * 60_000 &&
            newRow.last_autopause_at !== lastAutopauseRef.current
          ) {
            lastAutopauseRef.current = newRow.last_autopause_at;
            toast.warning("Campagne in pausa automatica", {
              description:
                newRow.last_autopause_reason ??
                "Lo Spend Guard ha messo in pausa le campagne attive. Verifica e riattiva manualmente.",
              duration: 10000,
            });
            qc.invalidateQueries({ queryKey: ["meta-campaigns"] });
            qc.invalidateQueries({ queryKey: ["ad-spend-guard", companyId] });
          }
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(guardChannel);
    };
  }, [companyId, qc]);
}
