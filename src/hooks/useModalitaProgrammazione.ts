
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import type { Config } from "@/lib/programmazione/modalita";

import { toast } from "sonner";
export async function operativa<T>(
  name: string,
  args: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await (
    supabase as unknown as {
      rpc: (
        name: string,
        args: Record<string, unknown>,
      ) => Promise<{
        data: T;
        error: { code: string; message: string } | null;
      }>;
    }
  ).rpc(name, args);
  if (error) throw error;
  return data;
}
export function useModalita() {
  const auth = useAuth();
  const company = auth.effectiveCompany?.id;
  const key = [
    "programmazione-modalita",
    company,
    auth.user?.id,
    auth.viewAsUserId,
    auth.viewAsRole,
    auth.role,
  ];
  const qc = useQueryClient();
  const read = useQuery({
    queryKey: key,
    enabled: !!company && !!auth.user,
    staleTime: 60000,
    retry: false,
    queryFn: () =>
      operativa<Config>("programmazione_modalita", { p_company_id: company }).catch((error: unknown) => {
        const e = error as { code?: string; message?: string };
        if (e?.code !== "PGRST202" || !e.message?.includes("programmazione_modalita")) throw error;
        return { disponibile: false, attiva: false, ai: false, admin: false,
          origine: "automatica", vista: "lavagna", versione: 0 } satisfies Config;
      }),
  });
  const save = useMutation({
    mutationFn: (cfg: Config) =>
      operativa<Config>("programmazione_modalita", {
        p_company_id: company,
        p_config: cfg,
      }),
    onSuccess: (data) => {
      qc.setQueryData(key, data);
      toast.success("Preferenze aziendali salvate");
    },
    onError: () =>
      toast.error(
        "Impossibile salvare. Verifica i permessi e ricarica le impostazioni.",
      ),
  });
  return { read, save, company };
}
