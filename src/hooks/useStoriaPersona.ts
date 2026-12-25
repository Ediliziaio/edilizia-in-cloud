import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/personale/readAllPages";
import type { FontiStoria } from "@/lib/personale/storiaPersona";

/** Le parti della storia che la pagina non ha già letto. Il database dà i costi solo a chi ha «Costi», i DPI a chi segue operai o sicurezza. */
export function useStoriaPersona(p: { id: string; company_id: string; employee_id: string | null }, vede: { costi: boolean; dpi: boolean; squadra: boolean }) {
  /* Il nome della squadra lo sa già la pagina: qui si legge solo da quando. */
  const { company_id: azienda, employee_id: dipendente } = p;
  return useQuery({
    queryKey: ["hr-storia-persona", azienda, p.id, dipendente, vede.costi, vede.dpi, vede.squadra],
    staleTime: 60_000,
    queryFn: async ({ signal }): Promise<Pick<FontiStoria, "costi" | "dpi"> & { inSquadraDal: string | null }> => {
      const [costi, dpi, squadra] = await Promise.all([
        vede.costi && dipendente ? readAllPages((da, a) => supabase.from("costi_orari_storico").select("id, valido_dal, costo_orario")
          .eq("company_id", azienda).eq("tipo", "dipendente").eq("risorsa_id", dipendente).order("valido_dal").order("id").range(da, a).abortSignal(signal)) : [],
        vede.dpi && dipendente ? readAllPages((da, a) => supabase.from("employee_dpi_consegne").select("id, dpi_type, consegna_date, return_date")
          .eq("company_id", azienda).eq("employee_id", dipendente).eq("annullata", false).order("consegna_date").order("id").range(da, a).abortSignal(signal)) : [],
        vede.squadra ? supabase.from("squadre_componenti").select("created_at").eq("company_id", azienda).eq("hr_profilo_id", p.id)
          .order("created_at", { ascending: false }).limit(1).abortSignal(signal).maybeSingle().then(({ data, error }) => { if (error) throw error; return data; }) : null,
      ]);
      return { costi, dpi, inSquadraDal: squadra?.created_at ?? null };
    },
  });
}
