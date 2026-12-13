import { format } from "date-fns";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

export interface GiornoOre {
  giorno: string; approvate: number; da_approvare: number; respinte: number; cantieri: string[];
  attivita?: string[]; anomalie?: string[]; correzioni?: string[];
}
export interface MieOre {
  mese: string; totale_approvate: number; totale_da_approvare: number; giorni: GiornoOre[];
  stato_periodo?: "aperto" | "chiuso"; revisione?: number | null;
}

export function useMieOre(mese: Date) {
  const { user, profile, effectiveCompany } = useAuth();
  const azienda = profile?.company_id;
  const chiave = format(mese, "yyyy-MM");
  return useQuery({
    queryKey: ["campo-mie-ore", azienda, user?.id, chiave],
    enabled: !!user?.id && !!azienda && azienda === effectiveCompany?.id,
    staleTime: 60_000,
    queryFn: async (): Promise<MieOre> => {
      const { data, error } = await (supabase as unknown as {
        rpc: (n: "campo_mie_ore", a: { p_mese: string }) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
      }).rpc("campo_mie_ore", { p_mese: `${chiave}-01` });
      if (error) throw error;
      const d = (data ?? {}) as Partial<MieOre>;
      if (d.mese !== chiave || !Array.isArray(d.giorni)) throw new Error("Registro mensile incompleto");
      return {
        mese: d.mese ?? chiave, totale_approvate: Number(d.totale_approvate ?? 0), totale_da_approvare: Number(d.totale_da_approvare ?? 0),
        stato_periodo: d.stato_periodo, revisione: d.revisione,
        giorni: (d.giorni ?? []).map(g => ({ ...g, approvate: Number(g.approvate), da_approvare: Number(g.da_approvare), respinte: Number(g.respinte) })),
      };
    },
  });
}
