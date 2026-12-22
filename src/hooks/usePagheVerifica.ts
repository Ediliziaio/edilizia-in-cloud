import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { controlloBozze } from "@/lib/finance/controlloAnno";
import { readAllPages } from "@/lib/personale/readAllPages";
import { supabase } from "@/integrations/supabase/client";
export function usePagheVerifica(
  company: string,
  anno: number,
  amministra: boolean,
) {
  const { user } = useAuth();
  return useQuery({
    staleTime: 60000,
    queryKey: ["costi-cedolini-verifica", company, anno, user?.id, "copertura"],
    enabled: amministra && !!user,
    retry: false,
    queryFn: async ({ signal }) => {
      const rows = await readAllPages((da, a) =>
        supabase
          .from("cedolini")
          .select("employee_id,mese,stato,lordo,contributi_datore,mensilita")
          .eq("company_id", company)
          .eq("anno", anno)
          .order("id")
          .range(da, a)
          .abortSignal(signal),
      );
      return {
        righe: rows,
        mesi: Array.from({ length: 12 }).map((_, i) =>
          controlloBozze(rows, i + 1),
        ),
      };
    },
  });
}
