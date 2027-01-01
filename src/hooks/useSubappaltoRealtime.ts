import { subscribeChannel } from "@/lib/realtime/subscribeChannel";
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** Il canale avvisa dei cambiamenti: il giro serve solo a recuperare un evento perso. Era 10 s. */
export const GIRO_CON_CANALE_MS = 120_000;
/** Documenti della ditta: nessun evento in diretta, li rilegge il giro. */
export const GIRO_SENZA_CANALE_MS = 60_000;

const keys = {
  fatture_ricevute: ["movimenti-sal", "fatture-sub", "fornitore-fatture-debiti", "fattura-controllo-subappalto"],
  sal_subappaltatori: ["sal-sub", "sal-sub-tutti", "order-subcontract-statistics"],
  ritenute_garanzia: ["ritenute-sub", "ritenute-sub-tutte"],
  contratti_subappalto: ["contratti-sub", "firme-subappalto"],
  subappaltatori_sicurezza: ["subappaltatore", "documenti-sub", "sub-doc-compliance"],
};

const seguite = new Set(Object.values(keys).flat());

export function useSubappaltoRealtime(companyId: string, id?: string) {
  const client = useQueryClient();
  useEffect(() => {
    if (!companyId || !id) return;
    const channel = supabase.channel(`ditta-${companyId}-${id}`);
    const pending = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    for (const [table, prefixes] of Object.entries(keys)) {
      channel.on("postgres_changes", {
        event: "*", schema: "public", table, filter: `company_id=eq.${companyId}`,
      }, () => {
        prefixes.forEach(k => pending.add(k));
        if (timer !== undefined) return;
        timer = setTimeout(() => {
          const batch = new Set(pending);
          pending.clear();
          timer = undefined;
          void client.invalidateQueries({
            type: "active",
            predicate: q => batch.has(String(q.queryKey[0])),
          });
        }, 150);
      });
    }
    // Alla riconnessione si rilegge: gli eventi passati mentre il canale era giù non tornano.
    let collegato = false;
    subscribeChannel(channel, "ditta", {
      onSubscribed: () => {
        if (collegato) void client.invalidateQueries({ type: "active", predicate: q => seguite.has(String(q.queryKey[0])) });
        collegato = true;
      },
    });
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [companyId, id, client]);
}
