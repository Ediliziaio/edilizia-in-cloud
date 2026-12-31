import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const chiaveQrCantiere = (orderId: string) => ["commessa-qr-cantiere", orderId] as const;

/** Il QR dei documenti di cantiere di una commessa, se è attivo. Lo legge solo chi lo può gestire. */
export function useQrCantiere(orderId: string, attivo = true) {
  return useQuery({
    queryKey: chiaveQrCantiere(orderId),
    enabled: attivo && !!orderId,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("commessa_qr_cantiere").select("token, documento_ids, revisione").eq("order_id", orderId).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}
