import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import type { HrGiornata } from "@/types/hr";

import { readAllPages } from "@/lib/personale/readAllPages";
import { coperturaGiornata, oreAssenzaGiorno, type AssenzaPresenze } from "@/lib/personale/assenzePresenze";

export interface GiornataWithProfilo extends HrGiornata {
  ore_assenza?: number | null;
  profilo_nome: string;
  profilo_cognome: string;
  profilo_colore: string;
  profilo_mansione: string | null;
  profilo_reparto: string | null;
}

export function useGiornate(dateFrom: string, dateTo: string, options?: { enabled?: boolean; refetchOnMount?: "always" }) {
  const companyId = useEffectiveCompanyId();

  return useQuery({
    queryKey: ["hr-giornate", companyId, dateFrom, dateTo],
    queryFn: async ({ signal }) => {
      if (!companyId) return [];
      const {error: orarioError} = await supabase.rpc("hr_completa_presenze_orario" as never,
        {p_company:companyId,p_dal:dateFrom,p_al:dateTo} as never);
      if (orarioError) throw orarioError;
      const giornate: GiornataWithProfilo[] = [];
      // Un mese può superare le 1000 giornate (persone × giorni): leggere
      // soltanto il primo blocco produceva riepiloghi silenziosamente parziali.
      const pageSize = 500;
      for (let from = 0; ; from += pageSize) {
        const { data, error } = await supabase
          .from("hr_giornate")
          .select(
            "*, hr_profili!hr_giornate_profilo_id_fkey(nome, cognome, colore_avatar, mansione, reparto)",
          )
          .eq("company_id", companyId)
          .gte("data", dateFrom)
          .lte("data", dateTo)
          .order("data", { ascending: true })
          .order("id", { ascending: true })
          .range(from, from + pageSize - 1)
          .abortSignal(signal);

        if (error) throw error;

        giornate.push(
          ...((data || []).map((g) => ({
            ...g,
            profilo_nome: g.hr_profili?.nome || "",
            profilo_cognome: g.hr_profili?.cognome || "",
            profilo_colore: g.hr_profili?.colore_avatar || "#0EA5E9",
            profilo_mansione: g.hr_profili?.mansione,
            profilo_reparto: g.hr_profili?.reparto,
          })) as GiornataWithProfilo[]),
        );
        if (!data || data.length < pageSize) break;
      }
      const richieste = giornate.some(g => ["ferie", "permesso", "rol", "assente"].includes(g.stato))
        ? await readAllPages<AssenzaPresenze & {profilo_id:string}>((from,to) => supabase.from("hr_richieste")
          .select("id,profilo_id,tipo,stato,data_inizio,data_fine,ore_richieste,updated_at,consumo_calendario,consumo_minuti,consumo_permessi")
          .eq("company_id",companyId).eq("stato","approvata").lte("data_inizio",dateTo).gte("data_fine",dateFrom)
          .order("id").range(from,to).abortSignal(signal)
          .overrideTypes<(AssenzaPresenze & {profilo_id:string})[], {merge:false}>()) : [];
      const perPersona = new Map<string, AssenzaPresenze[]>();
      for (const r of richieste) perPersona.set(r.profilo_id,[...(perPersona.get(r.profilo_id)??[]),r]);
      return giornate.map(g => {
        const ore_assenza = ["ferie","permesso","rol","assente"].includes(g.stato)
          ? oreAssenzaGiorno(perPersona.get(g.profilo_id)??[],g.data,g.ore_previste)
          : ["presente","smart_working","trasferta"].includes(g.stato)?0:null;
        return {...g,ore_assenza,ore_mancanti:ore_assenza == null ? g.ore_mancanti
          : coperturaGiornata(g.ore_previste,g.ore_lavorate,ore_assenza,g.ore_straordinario??0).mancanti ?? g.ore_mancanti};
      });
    },
    enabled: !!companyId && options?.enabled !== false,
    refetchOnMount: options?.refetchOnMount,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

export function useGiornateSummary(dateFrom: string, dateTo: string) {
  const {
    data: giornate = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useGiornate(dateFrom, dateTo);

  const presenti = giornate.filter((g) => g.stato === "presente").length;
  const assenti = giornate.filter((g) => g.stato === "assente").length;
  const ferie = giornate.filter((g) => g.stato === "ferie").length;
  const malattia = giornate.filter((g) => g.stato === "malattia").length;
  const oreTotali = giornate.reduce((sum, g) => sum + (g.ore_lavorate || 0), 0);
  const anomalie = giornate.filter((g) => g.anomalia).length;

  return {
    giornate,
    isLoading,
    isError,
    error,
    refetch,
    summary: { presenti, assenti, ferie, malattia, oreTotali, anomalie },
  };
}
