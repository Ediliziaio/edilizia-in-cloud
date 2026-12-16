import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { retryAuthorizedRead } from "@/lib/retryAuthorizedRead";
import type { CampagnaAgenzia, ClienteAgenzia } from "@/lib/agenzia/riepilogo";

export function useClientiAgenzia(dal: string, al: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["agenzia", "clienti", user?.id, dal, al],
    enabled: !!user?.id,
    staleTime: 60_000,
    retry: retryAuthorizedRead,
    queryFn: async (): Promise<ClienteAgenzia[]> => {
      const { data, error } = await supabase.rpc("agenzia_riepilogo_clienti" as never, { p_dal: dal, p_al: al } as never);
      if (error) throw error;
      return (data ?? []) as ClienteAgenzia[];
    },
  });
}

export function useCampagneCliente(companyId: string, dal: string, al: string, attivo: boolean) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["agenzia", "campagne", user?.id, companyId, dal, al],
    enabled: !!user?.id && attivo,
    staleTime: 60_000,
    retry: retryAuthorizedRead,
    queryFn: async (): Promise<CampagnaAgenzia[]> => {
      const { data, error } = await supabase.rpc("agenzia_campagne_cliente" as never, { p_azienda: companyId, p_dal: dal, p_al: al } as never);
      if (error) throw error;
      return (data ?? []) as CampagnaAgenzia[];
    },
  });
}
