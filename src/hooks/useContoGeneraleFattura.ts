import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";

export interface ContoGenerale { id: string; codice: string; descrizione: string }
export interface ContestoContoGenerale {
  contabilita_attiva: boolean;
  version: string;
  conto_generale_id: string | null;
  conto_effettivo: ContoGenerale | null;
  categoria_storica: string | null;
  conti: ContoGenerale[];
  modificabile: boolean;
}
const rpc = supabase as unknown as { rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; code?: string } | null }> };

export function useContoGeneraleFattura(companyId: string, fatturaId: string) {
  const qc = useQueryClient();
  const key = ["fattura-conto-generale", companyId, fatturaId];
  const contesto = useQuery({
    queryKey: key,
    enabled: !!companyId && !!fatturaId,
    queryFn: async () => {
      const { data, error } = await rpc.rpc("fattura_conto_generale_leggi", { p_company: companyId, p_fattura: fatturaId });
      if (error) throw error;
      if (!data || typeof data !== "object" || typeof (data as ContestoContoGenerale).contabilita_attiva !== "boolean" || typeof (data as ContestoContoGenerale).version !== "string" || !Array.isArray((data as ContestoContoGenerale).conti)) throw new Error("Risposta del server non valida");
      return data as ContestoContoGenerale;
    },
  });
  const salva = useMutation({
    mutationFn: async ({ contoId, atteso, version }: { contoId: string; atteso: string | null; version: string }) => {
      const { data, error } = await rpc.rpc("fattura_conto_generale_salva", { p_company: companyId, p_fattura: fatturaId, p_conto: contoId, p_atteso: atteso, p_version: version });
      if (error) throw error;
      return { invariata: !!data && typeof data === "object" && "invariata" in data && data.invariata === true };
    },
    onSuccess: result => result.invariata ? qc.invalidateQueries({ queryKey: key }) : refreshFinancialQueries(qc),
    // Un conflitto rilegge solo il conto autorevole, senza annunciare un commit finanziario.
    onError: () => qc.invalidateQueries({ queryKey: key }),
  });
  return { contesto, salva };
}
