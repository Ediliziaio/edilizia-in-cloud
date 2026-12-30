import { campiPreventivoUfficio } from "@/lib/campiPreventivoUfficio";
/** Letture del preventivo «classico» usate dal suo popup: il documento intero, le voci e gli allegati. */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";

/** Mentre è dal cliente si rilegge da solo: aperto e firmato si vedono senza ricaricare. */
export function usePreventivoClassico(id: string | undefined, companyId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.quotes.detail(id),
    enabled: !!id && !!companyId,
    refetchOnWindowFocus: "always",
    refetchInterval: ({ state }) => state.data?.status === "inviata" ? 15_000 : false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("quotes")
        .select(campiPreventivoUfficio)
        .eq("id", id!)
        .eq("company_id", companyId!)
        .single();
      if (error) throw error;
      return { ...data, signature_token: null as string | null, signed_by_ip: null as string | null };
    },
  });
}

export function useVociClassico(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.quotes.items(id),
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("quote_items")
        .select("*")
        .eq("quote_id", id!)
        .order("sort_order");
      if (error) throw error;
      return data;
    },
  });
}

export function useAllegatiClassico(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.quotes.attachments(id),
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("quote_pdf_attachments")
        .select("*, quote_pdf_materials(*)")
        .eq("quote_id", id!)
        .order("sort_order");
      if (error) throw error;
      return data;
    },
  });
}
