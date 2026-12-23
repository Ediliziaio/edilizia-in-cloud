import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ADMIN_REVENUE_COMPANY_SELECT, applyPlanPriceOverride, type AdminRevenueCompanyLike } from "@/lib/adminRevenue";
import { dettaglioAzione, LIMITE_STORICO, type DatiContatti } from "@/lib/admin/userDirectory";

export interface AziendaAccessibile { id: string; nome: string; ruolo: string; stato: string }
export interface TentativoAccesso { id: string; riuscito: boolean; motivo: string | null; ip: string | null; quando: string }
export interface AzioneRegistrata { id: string; azione: string; autore: string | null; motivo: string | null; quando: string }

export interface ContattiSalvati extends DatiContatti { versione: number }

/** I dati come sono salvati adesso: nome e cognome separati, e la versione per non sovrascrivere altri. */
export function useAdminUserContacts(userId: string) {
  return useQuery({
    queryKey: ["admin-user-contacts", userId],
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<ContattiSalvati> => {
      const { data, error } = await supabase.from("profiles").select("first_name, last_name, phone, email, version").eq("id", userId).single();
      if (error) throw error;
      return { nome: data.first_name ?? "", cognome: data.last_name ?? "", telefono: data.phone ?? "", email: data.email ?? "", versione: data.version };
    },
  });
}

/** Aziende a cui una persona accede oltre a quella principale. */
export function useAdminUserCompanies(userId: string | null) {
  return useQuery({
    queryKey: ["admin-user-companies", userId],
    enabled: !!userId,
    staleTime: 60_000,
    queryFn: async (): Promise<AziendaAccessibile[]> => {
      const { data, error } = await supabase.from("multi_company_access")
        .select("company_id, access_role, status, companies(name)").eq("user_id", userId!).order("created_at");
      if (error) throw error;
      return (data ?? []).map((r) => ({
        id: r.company_id, nome: (r.companies as { name: string } | null)?.name ?? "Azienda", ruolo: r.access_role, stato: r.status ?? "active",
      }));
    },
  });
}

export type StatoAzienda = Omit<AdminRevenueCompanyLike, "subscription_plans"> & {
  trial_ends_at: string | null;
  subscription_plans: { name: string; price_monthly: number; price_yearly?: number | null } | null;
};

/** Piano, pagamento e prova dell'azienda, con la stessa regola della pagina Clienti. Vuoto se non è visibile. */
export function useAdminUserCompanyState(companyId: string) {
  return useQuery({
    queryKey: ["admin-user-company-state", companyId],
    staleTime: 60_000,
    queryFn: async (): Promise<StatoAzienda | null> => {
      const { data, error } = await supabase.from("companies")
        .select(ADMIN_REVENUE_COMPANY_SELECT.replace("(price_monthly,", "(name, price_monthly,")).eq("id", companyId).maybeSingle();
      if (error) throw error;
      return data ? applyPlanPriceOverride([data as unknown as StatoAzienda])[0] : null;
    },
  });
}

/** Ultimi ingressi, riusciti e no. Il registro è per email: comprende anche chi ha sbagliato password. */
export function useAdminUserLogins(userId: string | null, email: string | null) {
  return useQuery({
    queryKey: ["admin-user-logins", userId, email],
    enabled: !!userId && !!email,
    staleTime: 30_000,
    queryFn: async (): Promise<TentativoAccesso[]> => {
      const { data, error } = await supabase.from("login_attempts")
        .select("id, success, failure_reason, ip_address, created_at").eq("email", email!)
        .order("created_at", { ascending: false }).limit(LIMITE_STORICO);
      if (error) throw error;
      return (data ?? []).map((r) => ({
        id: r.id, riuscito: r.success, motivo: r.failure_reason, ip: r.ip_address == null ? null : String(r.ip_address), quando: r.created_at ?? "",
      }));
    },
  });
}

/** Cosa è stato fatto su questo account e da chi, dal registro attività di piattaforma. */
export function useAdminUserAudit(userId: string | null) {
  return useQuery({
    queryKey: ["admin-user-audit", userId],
    enabled: !!userId,
    staleTime: 30_000,
    queryFn: async (): Promise<AzioneRegistrata[]> => {
      const { data, error } = await supabase.from("admin_audit_log")
        .select("id, action, user_id, details, created_at").eq("target_id", userId!)
        .order("created_at", { ascending: false }).limit(LIMITE_STORICO);
      if (error) throw error;
      const autori = [...new Set((data ?? []).map((r) => r.user_id).filter((x): x is string => !!x))];
      const nomi = new Map<string, string>();
      if (autori.length > 0) {
        // Senza nome la voce resta leggibile: l'autore non deve far sparire lo storico.
        const { data: profili } = await supabase.from("profiles").select("id, first_name, last_name, email").in("id", autori);
        for (const p of profili ?? []) nomi.set(p.id, [p.first_name, p.last_name].filter(Boolean).join(" ") || p.email || "");
      }
      return (data ?? []).map((r) => ({
        id: r.id, azione: r.action, autore: (r.user_id && nomi.get(r.user_id)) || null,
        motivo: dettaglioAzione(r.details), quando: r.created_at ?? "",
      }));
    },
  });
}
