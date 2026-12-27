import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/**
 * La sospensione per mancato pagamento è accesa? La risposta sta nel database
 * (`sospensione_automatica_attiva`), la stessa che legge il controllo notturno.
 * Finché non si sa, o se la lettura fallisce, vale «no»: a un cliente non si
 * annuncia una sospensione che forse non arriva.
 */
export function useSospensioneAutomatica(serve: boolean): boolean {
  const { data } = useQuery({
    queryKey: ["sospensione-automatica-attiva"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("sospensione_automatica_attiva");
      if (error) throw error;
      return data === true;
    },
    enabled: serve,
    staleTime: 5 * 60 * 1000,
    meta: { silent: true },
  });
  return data === true;
}
