// src/hooks/useFornitoriAnagrafica.ts
// I fornitori attivi dell'azienda con i contatti, per scegliere tecnici e imprese nei dati della
// commessa generale (07/12/2026). Una lettura sola, condivisa fra i campi.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";

export interface FornitoreContatti {
  id: string;
  nome: string;
  telefono: string | null;
  email: string | null;
  referente: string | null;
}

export function useFornitoriAnagrafica(abilitato = true) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["fornitori-anagrafica-contatti", companyId],
    enabled: !!companyId && abilitato,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<FornitoreContatti[]> => {
      const { data, error } = await supabase
        .from("suppliers")
        .select("id, name, phone, email, contact_name, contact_phone, contact_email")
        .eq("company_id", companyId!)
        .eq("is_active", true)
        .order("name")
        .limit(2000);
      if (error) throw error;
      return (data ?? []).map((f) => ({
        id: f.id,
        nome: f.name,
        telefono: f.phone || f.contact_phone || null,
        email: f.email || f.contact_email || null,
        referente: f.contact_name || null,
      }));
    },
  });
}

/** Il fornitore con quel nome (senza badare a maiuscole e spazi), se c'è. */
export function trovaFornitore(fornitori: readonly FornitoreContatti[] | undefined, nome: string): FornitoreContatti | null {
  const n = nome.trim().toLowerCase().replace(/\s+/g, " ");
  if (!n || !fornitori) return null;
  return fornitori.find((f) => f.nome.trim().toLowerCase().replace(/\s+/g, " ") === n) ?? null;
}
