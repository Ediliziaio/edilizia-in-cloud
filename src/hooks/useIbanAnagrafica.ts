/**
 * L'IBAN di addebito del cliente, preso e tenuto sull'anagrafica fiscale
 * (`anagrafiche_native.iban_cliente`): con RiBa e RID è quello che va in fattura e nell'XML,
 * e si riscriveva a mano a ogni documento perché nessuna schermata lo chiedeva (02/12/2026).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const chiaveIbanAnagrafica = (anagraficaId?: string | null) => ["anagrafica-iban", anagraficaId] as const;

export interface IbanAnagrafica {
  iban_cliente: string | null;
  bic_cliente: string | null;
  banca_cliente: string | null;
}

export function useIbanAnagrafica(anagraficaId?: string | null) {
  return useQuery({
    queryKey: chiaveIbanAnagrafica(anagraficaId),
    enabled: !!anagraficaId,
    queryFn: async (): Promise<IbanAnagrafica | null> => {
      const { data, error } = await supabase
        .from("anagrafiche_native")
        .select("iban_cliente, bic_cliente")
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
  return useMutation({
    mutationFn: async ({ anagraficaId, iban, bic }: { anagraficaId: string; iban: string; bic?: string | null }) => {
      const campi: { iban_cliente: string; bic_cliente?: string } = { iban_cliente: iban };
      if (bic != null) campi.bic_cliente = bic;
      const { error } = await supabase.from("anagrafiche_native").update(campi).eq("id", anagraficaId);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: chiaveIbanAnagrafica(v.anagraficaId) });
    },
  });
}
