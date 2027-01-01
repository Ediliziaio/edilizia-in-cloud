import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import { chiaveAffidamenti, type AffidamentoChiFaCosa } from "@/lib/subappaltatori/affidamentiCommessa";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/** Gli affidamenti di una commessa: la stessa cache per la finestra e per i contratti delle ditte. */
export function useAffidamentiCommessa(orderId: string) {
  return useQuery({
    queryKey: chiaveAffidamenti(orderId),
    queryFn: async (): Promise<AffidamentoChiFaCosa[]> => {
      const data = await tutteLePagine<AffidamentoChiFaCosa>((from, to) => db.from("subappalto_affidamenti")
        .select("id, voce_id, attivita, subappaltatore_id, quantita, prezzo_unitario, origine_prezzo, comprende, stato, contratto_id, ditta:subappaltatori(ragione_sociale)")
        .eq("order_id", orderId).order("id").range(from, to));
      return ((data ?? []) as AffidamentoChiFaCosa[]).map((a) => ({ ...a, quantita: Number(a.quantita), prezzo_unitario: a.prezzo_unitario == null ? null : Number(a.prezzo_unitario) }));
    },
  });
}
