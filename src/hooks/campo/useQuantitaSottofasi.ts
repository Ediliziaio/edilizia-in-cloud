import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export async function leggiQuantitaSottofasi(orderId: string) {
  const { data, error } = await supabase.rpc("campo_quantita_sottofasi", { p_order_id: orderId });
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error("Quantità del computo non disponibili");
  const mappa = new Map<string, {quantita: number; unita: string | null}>();
  for (const r of data) {
    const quantita = Number(r.quantita);
    if (!r.subphase_id || !Number.isFinite(quantita) || quantita <= 0 || mappa.has(r.subphase_id)) {
      throw new Error("Quantità del computo non valida");
    }
    mappa.set(r.subphase_id, {quantita, unita: r.unita});
  }
  return mappa;
}

export function useQuantitaSottofasi(companyId?: string | null, orderId?: string) {
  return useQuery({
    queryKey: ["campo-quantita-sottofasi", orderId, companyId],
    enabled: !!orderId && !!companyId,
    staleTime: 60_000,
    retry: 1,
    queryFn: () => leggiQuantitaSottofasi(orderId!),
  });
}
