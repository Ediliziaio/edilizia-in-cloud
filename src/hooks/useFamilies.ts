/**
 * Preventivatore Verticalizzato Serramentisti — FASE 4.1
 *
 * Hook di lettura per le famiglie articoli verticalizzate, inclusi assi e
 * valori ammessi. Single round-trip tramite nested select Supabase.
 *
 * I tipi generati supabase non includono ancora le nuove tabelle (non è stata
 * rigenerata types.ts dopo FASE 2); usiamo `as never` sul from() — stesso
 * pattern di useArticoliNative.
 */

import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { queryKeys } from "@/lib/queryKeys";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import type {
  ArticleFamily,
  FamilyAxis,
  AxisValue,
  FamilyWithAxes,
} from "@/types/articleFamily";

/**
 * Carica tutte le famiglie attive della company corrente, con gli assi e i
 * valori annidati. Ordinamento: famiglie per sort_order, assi per sort_order,
 * valori per sort_order.
 *
 * IMPORTANT: filtra `deleted_at IS NULL` per escludere gli elementi nel
 * cestino (soft-delete). Per la lista cestino usare `useFamiliesCestino`.
 */
export function useFamilies(options?: { includeInactive?: boolean; conSchede?: boolean }) {
  // Di default carica solo gli articoli attivi: è la fonte del preventivatore/
  // QuoteBuilder, che NON deve mai vedere articoli disattivati. La pagina di
  // gestione Listino passa includeInactive per poterli vedere/riattivare e usa
  // una queryKey distinta, così le due cache non si calpestano.
  const includeInactive = options?.includeInactive ?? false;
  const companyId = useEffectiveCompanyId();

  const query = useQuery({
    queryKey: includeInactive
      ? ([...queryKeys.articleFamilies.list(companyId ?? undefined), "with-inactive"] as const)
      : queryKeys.articleFamilies.list(companyId ?? undefined),
    enabled: !!companyId,
    queryFn: async ({ signal }): Promise<FamilyWithAxes[]> => {
      type FamilyRow = ArticleFamily & { axes: Array<FamilyAxis & { values: AxisValue[] }> };
      const rows = await loadCatalogPages<FamilyRow>(async (from, to) => {
        const { data, error } = await supabase
          .from("article_families" as never)
          .select(
            `*,
             axes:article_family_axes(
               *,
               values:article_family_axis_values(*)
             )`,
          )
          .eq("company_id", companyId!)
          .in("attivo", includeInactive ? [true, false] : [true])
          .is("deleted_at", null)
          // ID come ultimo criterio: nomi e sort_order possono coincidere.
          .order("sort_order", { ascending: true })
          .order("nome", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to)
          .abortSignal(signal);
        return { data: data as unknown as FamilyRow[] | null, error };
      });

      // Ordina assi e valori lato client: Supabase non garantisce l'ordine
      // nei nested select.
      return rows.map((f) => ({
        ...f,
        axes: [...(f.axes ?? [])]
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((ax) => ({
            ...ax,
            values: [...(ax.values ?? [])].sort(
              (a, b) => a.sort_order - b.sort_order,
            ),
          })),
      }));
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  // Separata dal catalogo: un errore nei documenti non blocca la vendita.
  const schede = useQuery({
    queryKey: ["listino-schede-famiglie", companyId],
    enabled: !!companyId && !!options?.conSchede,
    queryFn: async ({ signal }) => {
      const file = await loadCatalogPages<{id: string; family_id: string}>(async (from, to) => {
        const { data, error } = await supabase.from("article_family_documents" as never)
          .select("id,family_id").eq("company_id", companyId!)
          .eq("tipo", "scheda_tecnica").is("axis_value_id", null)
          .not("url", "is", null).neq("url", "")
          .order("id").range(from, to).abortSignal(signal);
        return { data: data as unknown as {id: string; family_id: string}[] | null, error };
      });
      const conteggi: Record<string, number> = {};
      for (const { family_id } of file) conteggi[family_id] = (conteggi[family_id] ?? 0) + 1;
      return conteggi;
    },
  });

  return {
    schede,
    families: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}

/**
 * Carica una singola famiglia con assi e valori. Usato dall'editor.
 */
export function useFamily(familyId: string | null | undefined) {
  const companyId = useEffectiveCompanyId();

  const query = useQuery({
    queryKey: queryKeys.articleFamilies.detail(familyId ?? undefined),
    enabled: !!familyId && !!companyId,
    queryFn: async (): Promise<FamilyWithAxes | null> => {
      const { data, error } = await supabase
        .from("article_families" as never)
        .select(
          `*,
           axes:article_family_axes(
             *,
             values:article_family_axis_values(*)
           )`,
        )
        .eq("company_id", companyId!)
        .eq("id", familyId!)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return null;

      const row = data as unknown as ArticleFamily & {
        axes: Array<FamilyAxis & { values: AxisValue[] }>;
      };

      return {
        ...row,
        axes: [...(row.axes ?? [])]
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((ax) => ({
            ...ax,
            values: [...(ax.values ?? [])].sort(
              (a, b) => a.sort_order - b.sort_order,
            ),
          })),
      };
    },
    staleTime: 1 * 60 * 1000,
  });

  return {
    family: query.data ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}

/**
 * Carica le famiglie nel cestino (soft-deleted). Verranno purgate
 * automaticamente 15 giorni dopo la cancellazione dal job pg_cron
 * `cleanup-cestino-article-families-15gg`. Fino ad allora l'utente puo'
 * ripristinarle da UI.
 *
 * NOTA: non carica assi/valori — il cestino è una vista light per scelta
 * (nome + data cancellazione + immagine sono sufficienti per decidere
 * ripristino/eliminazione definitiva).
 */
export function useFamiliesCestino() {
  const companyId = useEffectiveCompanyId();

  const query = useQuery({
    queryKey: [...queryKeys.articleFamilies.all, "cestino", companyId],
    enabled: !!companyId,
    queryFn: async (): Promise<ArticleFamily[]> => {
      const { data, error } = await supabase
        .from("article_families" as never)
        .select("*")
        .eq("company_id", companyId!)
        .not("deleted_at", "is", null)
        .order("deleted_at", { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as ArticleFamily[];
    },
    staleTime: 30 * 1000,
  });

  return {
    cestino: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
