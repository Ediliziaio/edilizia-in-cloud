import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/personale/readAllPages";
export type Doc = {
  id: string;
  nome_letto: string | null;
  mese: number;
  anno: number;
  hr_profilo_id: string | null;
  employee_id: string | null;
  cedolino_id: string | null;
  dati: unknown;
};
export function useBusteMese(
  company: string,
  anno: number,
  mese: number,
  enabled = true,
) {
  return useQuery({
    enabled,
    queryKey: ["paghe-scarto", company, anno, mese],
    gcTime: 0,
    queryFn: ({ signal }) =>
      readAllPages<Doc>((from, to) =>
        supabase
          .from("hr_paghe_documenti")
          .select(
            "id,nome_letto,mese,anno,hr_profilo_id,employee_id,cedolino_id,dati",
          )
          .eq("company_id", company)
          .eq("anno", anno)
          .eq("mese", mese)
          .eq("tipo", "cedolino")
          .is("sostituito_da", null)
          .order("id")
          .range(from, to)
          .abortSignal(signal)
          .overrideTypes<Doc[], { merge: false }>(),
      ),
  });
}
