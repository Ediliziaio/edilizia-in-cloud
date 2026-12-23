import { useQuery } from "@tanstack/react-query";
import { differenceInCalendarDays, format, subDays } from "date-fns";
import { supabase } from "@/integrations/supabase/client";

export interface Rilevazione { data: string; mrr_interno_cents: number; aziende_attive_interno: number }

/**
 * Quanto sono cambiati canone e aziende paganti in un mese. Si confrontano due
 * rilevazioni tra loro, mai col numero in pagina: lo storico usa i prezzi di
 * listino, la pagina anche quelli personalizzati. Senza due rilevazioni alla
 * distanza giusta non c'è confronto.
 */
export function confrontaMese(righe: Rilevazione[], oggi = new Date()) {
  const ordinate = [...righe].sort((a, b) => b.data.localeCompare(a.data));
  const ultima = ordinate[0];
  if (!ultima || differenceInCalendarDays(oggi, new Date(`${ultima.data}T00:00:00`)) > 3) return null;
  const distanza = (r: Rilevazione) => differenceInCalendarDays(new Date(`${ultima.data}T00:00:00`), new Date(`${r.data}T00:00:00`));
  const prima = ordinate.find(r => distanza(r) >= 30 && distanza(r) <= 37);
  if (!prima) return null;
  return { dal: prima.data, canone: (ultima.mrr_interno_cents - prima.mrr_interno_cents) / 100, paganti: ultima.aziende_attive_interno - prima.aziende_attive_interno };
}

export function useAndamentoCanoni(enabled: boolean) {
  return useQuery({
    queryKey: ["admin-andamento-canoni"],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from("mrr_snapshots")
        .select("data, mrr_interno_cents, aziende_attive_interno")
        // Le rilevazioni vecchie contavano anche i regalati.
        .eq("calcolo_affidabile", true)
        .gte("data", format(subDays(new Date(), 41), "yyyy-MM-dd"))
        .order("data", { ascending: false });
      if (error) throw error;
      return confrontaMese(data ?? []);
    },
    staleTime: 30 * 60_000,
  });
}
