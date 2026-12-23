// src/hooks/useLetteraSal.ts
// La lettera di trasmissione del SAL di contratto (generale_sal_lettere): la lettera di questo SAL,
// l'ultima lettera della stessa generale (da cui ripartono i dati fissi) e i dati dell'azienda per
// la testata. Gli importi non passano di qui: li calcola la lettera dal SAL.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { leggiLettera, type AziendaLettera, type ClienteLettera, type LetteraTrasmissione } from "@/lib/orders/generali/letteraTrasmissione";

const chiave = (generaleId: string) => ["generale-sal-lettere", generaleId] as const;

export interface LettereGenerale {
  /** La lettera salvata di ogni SAL, per id del SAL. */
  perSal: Map<string, Partial<LetteraTrasmissione>>;
  /** L'ultima lettera salvata della generale: da qui i dati fissi di una lettera nuova. */
  ultima: Partial<LetteraTrasmissione> | null;
}

export function useLettereGenerale(generaleId: string, enabled: boolean) {
  return useQuery({
    queryKey: chiave(generaleId),
    enabled,
    queryFn: async (): Promise<LettereGenerale> => {
      const { data, error } = await supabase
        .from("generale_sal_lettere")
        .select("sal_id, contenuto, updated_at")
        .eq("generale_id", generaleId)
        .order("updated_at", { ascending: false });
      if (error) throw error;
      const perSal = new Map<string, Partial<LetteraTrasmissione>>();
      let ultima: Partial<LetteraTrasmissione> | null = null;
      for (const r of data ?? []) {
        const l = leggiLettera(r.contenuto);
        if (!l) continue;
        perSal.set(r.sal_id, l);
        ultima ??= l;
      }
      return { perSal, ultima };
    },
  });
}

export function useSalvaLettera(generaleId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: { salId: string; companyId: string; lettera: LetteraTrasmissione }) => {
      const { error } = await supabase
        .from("generale_sal_lettere")
        .upsert(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          { sal_id: args.salId, generale_id: generaleId, company_id: args.companyId, contenuto: args.lettera as any },
          { onConflict: "sal_id" },
        );
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: chiave(generaleId) }),
  });
}

/** Testata della lettera: la sede legale dell'azienda che emette il SAL. */
export function useAziendaLettera(companyId: string | null | undefined) {
  return useQuery({
    queryKey: ["azienda-lettera", companyId],
    enabled: !!companyId,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<AziendaLettera | null> => {
      const { data, error } = await supabase
        .from("companies")
        .select("name, business_name, legal_address, legal_city, legal_postal_code, legal_province, vat_number, fiscal_code, pec, email, phone, logo_url, brand_primary_color, brand_secondary_color")
        .eq("id", companyId!)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const t = (v: string | null | undefined) => (v ?? "").trim() || null;
      const cittaRiga = [t(data.legal_postal_code), t(data.legal_city), t(data.legal_province) ? `(${t(data.legal_province)})` : null].filter(Boolean).join(" ");
      return {
        nome: t(data.business_name) ?? t(data.name) ?? "",
        indirizzo: [t(data.legal_address), cittaRiga || null].filter(Boolean).join(" – ") || null,
        citta: t(data.legal_city),
        partitaIva: t(data.vat_number),
        codiceFiscale: t(data.fiscal_code),
        pec: t(data.pec),
        email: t(data.email),
        telefono: t(data.phone),
        logoUrl: t(data.logo_url),
        colore: t(data.brand_primary_color),
        coloreSecondario: t(data.brand_secondary_color),
      };
    },
  });
}

/**
 * Il committente della commessa (anche generale) dalla sua scheda cliente: nome, via, città. Serve al
 * destinatario della lettera quando sulla commessa il nome del cliente non è scritto.
 */
export function useClienteLettera(orderId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["cliente-lettera", orderId],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<ClienteLettera | null> => {
      const { data: ordine, error } = await supabase.from("orders").select("customer_id").eq("id", orderId).maybeSingle();
      if (error) throw error;
      if (!ordine?.customer_id) return null;
      const { data: p, error: e2 } = await supabase
        .from("profiles")
        .select("business_name, first_name, last_name, address, postal_code, city, province")
        .eq("id", ordine.customer_id)
        .maybeSingle();
      if (e2) throw e2;
      if (!p) return null;
      const t = (v: string | null | undefined) => (v ?? "").trim() || null;
      const persona = [t(p.first_name), t(p.last_name)].filter(Boolean).join(" ") || null;
      const cittaRiga = [t(p.postal_code), t(p.city), t(p.province) ? `(${t(p.province)})` : null].filter(Boolean).join(" ") || null;
      return { nome: t(p.business_name) ?? persona, indirizzo: t(p.address), cittaRiga };
    },
  });
}
