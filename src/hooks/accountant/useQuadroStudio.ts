import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { retryAuthorizedRead } from "@/lib/retryAuthorizedRead";
import type { RigaQuadroStudio } from "@/lib/commercialista/quadroStudio";

export function useQuadroStudio(studioId: string | undefined, dal: string, al: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["accountant", "quadro", user?.id, studioId, dal, al],
    enabled: !!user?.id && !!studioId,
    staleTime: 60_000,
    retry: retryAuthorizedRead,
    queryFn: async (): Promise<RigaQuadroStudio[]> => {
      const { data, error } = await supabase.rpc("studio_quadro_clienti" as never, { p_studio: studioId, p_dal: dal, p_al: al } as never);
      if (error) throw error;
      return (data ?? []) as RigaQuadroStudio[];
    },
  });
}
