import { filtriRicercaParole } from "@/lib/ricerca/ricercaContatti";
import { useDebounce } from "@/hooks/useDebounce";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { queryKeys } from "@/lib/queryKeys";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";

export function useAnagraficheNative(
  testo?: string,
  includeInactive = false,
  complete = false,
) {
  const companyId = useEffectiveCompanyId();
  // Con `complete` ogni lettera rileggeva l'elenco intero, 250 righe alla volta.
  const search = useDebounce(testo?.trim() || undefined);

  return useQuery({
    queryKey: [
      "anagrafiche-native",
      "list",
      companyId ?? undefined,
      search,
      includeInactive,
      complete,
    ] as const,
    enabled: !!companyId,
    queryFn: async () => {
      const buildQuery = () => {
        let query = supabase
          .from("anagrafiche_native" as never)
          .select("*")
          .eq("company_id", companyId!)
          .order("ragione_sociale", { ascending: true })
          .order("id");

        if (!includeInactive) {
          query = query.eq("attivo", true);
        }

        // Ogni parola in uno dei campi: un privato si cerca anche per nome e cognome insieme.
        const campi = ["ragione_sociale", "nome", "cognome", "partita_iva", "codice_fiscale", "email"];
        for (const filtro of filtriRicercaParole(search ?? "", campi)) query = query.or(filtro);

        return query;
      };
      if (complete)
        return loadCatalogPages<{ id: string }>(
          (from, to) => buildQuery().range(from, to) as never,
        );
      const { data, error } = await buildQuery().limit(100);
      if (error) throw error;
      return (data as unknown[]) ?? [];
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

export function useAnagraficaNative(id: string | undefined) {
  const companyId = useEffectiveCompanyId();

  return useQuery({
    queryKey: [...queryKeys.anagraficheNative.detail(id), companyId],
    enabled: !!id && !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("anagrafiche_native" as never)
        .select("*")
        .eq("company_id", companyId!)
        .eq("id", id!)
        .single();

      if (error) throw error;
      return data as Record<string, unknown>;
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}
