import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const standardDocumenti = {
  giornale_cliente_default: false,
  giornale_pdf_firmate: true,
  rendiconto_indicatori: true,
};
export const chiaveDocumenti = (azienda?: string) => ["preferenze-documenti-cantiere", azienda];
export function usePreferenzeDocumentiCantiere(azienda?: string) {
  return useQuery({
    queryKey: chiaveDocumenti(azienda),
    enabled: !!azienda,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("companies")
        .select("giornale_cliente_default,giornale_pdf_firmate,rendiconto_indicatori")
        .eq("id", azienda!)
        .maybeSingle();
      if (error) throw error;
      const r = data;
      return {
        giornale_cliente_default: r?.giornale_cliente_default === true,
        giornale_pdf_firmate: r?.giornale_pdf_firmate !== false,
        rendiconto_indicatori: r?.rendiconto_indicatori !== false,
      };
    },
  });
}
