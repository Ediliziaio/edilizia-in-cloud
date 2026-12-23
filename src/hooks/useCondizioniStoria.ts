/** Cronologia dei modelli e dove sono usati (22/12/2026). */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import type { AmbitoCondizioni, Clausola } from "@/lib/condizioni/archivio";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface VersioneModello { versione: number; nome: string; clausole: Clausola[]; ambito: AmbitoCondizioni | null; created_at: string | null }
export interface UsoModello { modello_id: string; dove: string; documenti: number | null }
/** Le versioni salvate di un modello, dalla più recente. */
export function useVersioniModello(id: string | null | undefined) {
  return useQuery({
    queryKey: ["condizioni-versioni", id],
    enabled: !!id,
    staleTime: 60_000,
    queryFn: async (): Promise<VersioneModello[]> => {
      // `*`: la colonna `ambito` c'è solo dalla migrazione del 22/12/2026.
      const { data, error } = await db.from("condizioni_modelli_versioni").select("*").eq("modello_id", id).order("versione", { ascending: false }).limit(100);
      if (error) throw new Error(error.message);
      return (data ?? []) as VersioneModello[];
    },
  });
}

/** In quali preventivatori è associato ogni modello, e quanti documenti sono partiti con quello. */
export function useUsiModelli(attivo: boolean) {
  const { effectiveCompany } = useAuth();
  const azienda = effectiveCompany?.id;
  return useQuery({
    queryKey: ["condizioni-usi", azienda],
    enabled: attivo && !!azienda,
    staleTime: 60_000,
    retry: false,
    queryFn: async (): Promise<UsoModello[]> => {
      const { data, error } = await db.rpc("condizioni_usi", { p_company: azienda });
      if (error) throw new Error(error.message);
      return (data ?? []) as UsoModello[];
    },
  });
}
