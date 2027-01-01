import { filtriRicercaParole } from "@/lib/ricerca/ricercaContatti";
import { useDebounce } from "@/hooks/useDebounce";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import type { ClienteSnapshot } from "@/types/fatturazione";

export interface FornitoreDocumento {
  id: string; name: string; vat_number: string | null; fiscal_code: string | null; address: string | null;
  city: string | null; postal_code: string | null; province: string | null; country: string | null;
  pec: string | null; codice_sdi: string | null;
}

/** La sigla di due lettere; un nome scritto per esteso resta vuoto, così la si chiede. */
function siglaNazione(paese: string | null): string {
  const p = (paese ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(p) ? p : p === "ITALIA" || p === "ITALY" ? "IT" : "";
}

export function snapshotDaFornitore(f: FornitoreDocumento): ClienteSnapshot {
  return {
    ragione_sociale: f.name,
    tipo_cliente: "B2B",
    partita_iva: f.vat_number || undefined,
    codice_fiscale: f.fiscal_code || undefined,
    codice_sdi: f.codice_sdi || undefined,
    pec: f.pec || undefined,
    indirizzo_via: f.address || undefined,
    indirizzo_cap: f.postal_code || undefined,
    indirizzo_comune: f.city || undefined,
    indirizzo_provincia: f.province || undefined,
    indirizzo_nazione: siglaNazione(f.country),
  };
}

/** I fornitori fra cui scegliere nei documenti in cui l'altra parte è chi ci ha venduto (TD16-TD19). */
export function useFornitoriPerDocumento(testo: string, attivo: boolean) {
  const cerca = useDebounce(testo.trim());
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["fornitori-documento", companyId, cerca],
    enabled: attivo && !!companyId,
    queryFn: async () => {
      let query = supabase.from("suppliers")
        .select("id, name, vat_number, fiscal_code, address, city, postal_code, province, country, pec, codice_sdi")
        .eq("company_id", companyId!)
        .or("is_active.is.null,is_active.eq.true")
        .order("name")
        .order("id");
      for (const filtro of filtriRicercaParole(cerca, ["name", "vat_number", "fiscal_code"])) query = query.or(filtro);
      const { data, error } = await query.limit(100);
      if (error) throw error;
      return (data ?? []) as unknown as FornitoreDocumento[];
    },
  });
}
