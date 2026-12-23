import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** Contatti e dati fiscali di un'azienda: si leggono solo quando si apre il suo dettaglio. */
export function useAnagraficaCliente(id: string) {
  return useQuery({
    queryKey: ["admin-cliente-anagrafica", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("companies")
        .select("business_name, vat_number, fiscal_code, phone, pec, sdi_code, website, legal_address, legal_postal_code, legal_city, legal_province")
        .eq("id", id).single();
      if (error) throw error;
      return data;
    },
    staleTime: 60_000,
  });
}
