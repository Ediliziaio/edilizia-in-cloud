import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseBonusLines } from "@/lib/orders/bonusFiscali";

/** La ripartizione della commessa tra i bonus edilizi. Stessa chiave di BonusRipartizioneCard e CreaFatturaDialog. */
export function useOrderBonusLines(orderId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["order-bonus-lines", orderId],
    enabled: !!orderId && enabled,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("order_bonus_lines")
        .select("*")
        .eq("order_id", orderId)
        .order("position");
      if (error) throw error;
      return parseBonusLines(data);
    },
  });
}
