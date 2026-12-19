import { useQuery } from "@tanstack/react-query";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
export function useRoster(company: string, enabled: boolean) {
  const { user } = useAuth();
  const p = usePermissions();
  const allowed = enabled && !p.isLoading && p.canViewPersone;
  const result = useQuery({
    queryKey: ["registro-profili", company, user?.id],
    gcTime: 0,
    enabled: allowed,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("hr_profili")
        .select("id,user_id,nome,cognome")
        .eq("company_id", company)
        .eq("attivo", true)
        .not("user_id", "is", null)
        .order("cognome")
        .limit(1000);
      if (error) throw error;
      return data.flatMap((r) =>
        r.user_id
          ? [
              {
                id: r.user_id,
                nome: [r.nome, r.cognome].filter(Boolean).join(" "),
              },
            ]
          : [],
      );
    },
  });
  return allowed ? result.data : undefined;
}
