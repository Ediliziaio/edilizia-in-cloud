/**
 * L'IBAN di addebito del cliente, preso e tenuto sull'anagrafica fiscale
 * (`anagrafiche_native.iban_cliente`) per gli addebiti RiBa e RID.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

const chiaveIbanAnagrafica = (companyId?: string, userId?: string, anagraficaId?: string | null) =>
  ["anagrafica-iban", companyId, userId, anagraficaId] as const;

export interface IbanAnagrafica {
  iban_cliente: string | null;
  bic_cliente: string | null;
  banca_cliente: string | null;
}

export function useIbanAnagrafica(anagraficaId?: string | null) {
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const userId = user?.id;
  return useQuery({
    queryKey: chiaveIbanAnagrafica(companyId, userId, anagraficaId),
    enabled: !!companyId && !!userId && !!anagraficaId,
    queryFn: async (): Promise<IbanAnagrafica | null> => {
      const { data, error } = await supabase
        .from("anagrafiche_native")
        .select("iban_cliente, bic_cliente")
        .eq("company_id", companyId!)
        .eq("id", anagraficaId!)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      return { iban_cliente: data.iban_cliente ?? null, bic_cliente: data.bic_cliente ?? null, banca_cliente: null };
    },
  });
}

/** Ricorda l'IBAN sul cliente, così la prossima RiBa lo trova già scritto. */
export function useSalvaIbanAnagrafica() {
  const qc = useQueryClient();
  const { effectiveCompany, user } = useAuth();
  return useMutation({
    mutationFn: async ({ anagraficaId, iban, bic }: { anagraficaId: string; iban: string; bic?: string | null }) => {
      if (!effectiveCompany?.id || !user?.id) throw new Error("Azienda o utente mancante.");
      const campi: { iban_cliente: string; bic_cliente?: string | null } = { iban_cliente: iban };
      if (bic !== undefined) campi.bic_cliente = bic;
      const { data, error } = await supabase
        .from("anagrafiche_native")
        .update(campi)
        .eq("company_id", effectiveCompany.id)
        .eq("id", anagraficaId)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("L'anagrafica del cliente non è stata aggiornata.");
      return chiaveIbanAnagrafica(effectiveCompany.id, user.id, anagraficaId);
    },
    onSuccess: (queryKey) => {
      void qc.invalidateQueries({ queryKey });
    },
  });
}
