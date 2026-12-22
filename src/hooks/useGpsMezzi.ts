/** Il programma GPS dei furgoni: stato, collegamento, scollegamento. La password va solo al server, che la cifra. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";

export const PROGRAMMI_GPS = { geotab: "Geotab", webfleet: "Webfleet" } as const;
export type ProgrammaGps = keyof typeof PROGRAMMI_GPS;
export interface StatoGps {
  fornitore: ProgrammaGps; archivio: string; utente: string; stato: "collegato" | "da_ricollegare"; ultimo_giro: string | null; errore: string | null; furgoni: number; non_trovati: string[];
}
const db = supabase as unknown as { rpc: (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; code?: string } | null }> };

export function useGpsMezzi(abilitato: boolean) {
  const company = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["gps-mezzi", company],
    enabled: abilitato && !!company,
    queryFn: async (): Promise<StatoGps | null> => {
      const { data, error } = await db.rpc("gps_stato", { p_company: company });
      if (error?.code === "PGRST202") return null;
      if (error) throw new Error(error.message);
      return data as StatoGps | null;
    },
    retry: false,
    staleTime: 15_000,
  });
}

export function useAzioniGps() {
  const company = useEffectiveCompanyId();
  const qc = useQueryClient();
  const onSuccess = () => Promise.all([qc.invalidateQueries({ queryKey: ["gps-mezzi", company] }), qc.invalidateQueries({ queryKey: ["pedaggi", company] })]);
  return {
    collega: useMutation({
      mutationFn: async (v: { fornitore: ProgrammaGps; archivio: string; utente: string; password: string; chiave: string }) => {
        const { data, error } = await supabase.functions.invoke("gps-mezzi", { body: { azione: "collega", ...v } });
        if (error) {
          const corpo = await (error as { context?: Response }).context?.json?.().catch((): null => null) as { error?: string } | null;
          throw new Error(corpo?.error ?? "Il programma del GPS non risponde: riprova tra qualche minuto.");
        }
        return data as { soste: number };
      },
      onSuccess,
    }),
    scollega: useMutation({
      mutationFn: async () => {
        const { error } = await db.rpc("gps_scollega", { p_company: company });
        if (error) throw new Error(error.message);
      },
      onSuccess,
    }),
  };
}
