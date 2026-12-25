import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

/**
 * Il saldo dei crediti render, con la stessa chiave di `RenderCreditGate` e `RenderCreditsWidget`: un'azienda a
 * render illimitati non è mai «senza crediti», anche con saldo zero.
 */
export function useCreditiRender() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const { data, isSuccess } = useQuery({
    queryKey: ["render-credits", companyId],
    enabled: !!companyId,
    staleTime: 30_000,
    queryFn: async () => {
      const { data: riga, error } = await supabase
        .from("render_credits")
        .select("balance, unlimited")
        .eq("company_id", companyId!)
        .maybeSingle();
      if (error) throw error;
      const r = riga as { balance?: number; unlimited?: boolean } | null;
      return { balance: r?.balance ?? 0, unlimited: r?.unlimited === true };
    },
  });
  const illimitati = data?.unlimited === true;
  // Saldo non ancora letto o lettura fallita: non si dice «finiti», decide il server.
  const saldo = isSuccess ? (data?.balance ?? 0) : null;
  return { saldo, illimitati, esauriti: !illimitati && saldo !== null && saldo <= 0 };
}
