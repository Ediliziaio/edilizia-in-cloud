import {leggiRegistroPersonale} from "@/lib/personale/registroApi";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { personaleLocaleApi } from "@/lib/personale/localeApi";
import { supabase } from "@/integrations/supabase/client";
import type { RigaRegistro, TipoRegistro } from "@/lib/personale/registroEdile";
export interface ComandoPersonale {
  tipo: Exclude<TipoRegistro,"avviso">;
  entita: string;
  attesa: number;
  richiesta: string;
  dati: Record<string, unknown>;
}
export function useRegistroPersonale(company: string, profile: string | null) {
  const qc = useQueryClient();
  const key = ["hr-registro-personale", company, profile];
  const query = useQuery({
    queryKey: key,
    enabled: !!company,
    queryFn: ({signal}) => leggiRegistroPersonale(company,profile,false,signal),
    retry: false,
    staleTime: 15000,
  });
  const save = useMutation({
    mutationFn: async (cmd: ComandoPersonale) => {
      if ((import.meta.env.DEV && import.meta.env.VITE_PERSONALE_LOCALE === "true"))
        return personaleLocaleApi(
          company,
          profile,
          "registro",
          cmd,
        ) as Promise<RigaRegistro>;
      const rpc = supabase.rpc.bind(supabase) as unknown as (
        name: string,
        body: object,
      ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
      const { data, error } = await rpc("hr_scrivi_registro_personale", {
        p_company: company,
        p_profilo: profile,
        p_comando: cmd,
      });
      if (error) throw new Error(error.message);
      return data as RigaRegistro;
    },
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: ["hr-registro-personale", company] }),
      qc.invalidateQueries({ queryKey: ["hr-assenza-presenze"] }),
    ]),
  });
  return { ...query, save };
}
