/**
 * Le commesse di chi sta scrivendo o ha telefonato: una riga ciascuna, si apre con un tocco.
 * Si passa il cliente o, se si conosce solo quello, il contatto del CRM (che punta al suo cliente).
 * Chi non può vedere le commesse non lo monta: qui non arriva nessun importo.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const MASSIMO = 5;

export function CommesseCliente({ companyId, customerId, contactId }: { companyId: string; customerId?: string | null; contactId?: string | null }) {
  const t = useT();
  const commesse = useQuery({
    queryKey: ["commesse-di-chi-scrive", companyId, customerId ?? null, contactId ?? null],
    enabled: !!(customerId || contactId),
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const { supabase } = await import("@/integrations/supabase/client");
      let cliente = customerId ?? null;
      if (!cliente) {
        const contatto = await supabase.from("marketing_contacts").select("customer_profile_id")
          .eq("company_id", companyId).eq("id", contactId!).maybeSingle();
        if (contatto.error) throw contatto.error;
        cliente = contatto.data?.customer_profile_id ?? null;
      }
      if (!cliente) return [];
      const { data, error } = await supabase.from("orders")
        .select("id, order_code, description, status:order_statuses!orders_current_status_id_fkey(name, color)")
        .eq("company_id", companyId).eq("customer_id", cliente).is("deleted_at", null)
        .order("created_at", { ascending: false }).limit(MASSIMO + 1);
      if (error) throw error;
      return (data ?? []) as unknown as { id: string; order_code: string | null; description: string | null; status: { name: string; color: string | null } | null }[];
    },
  });
  if (!customerId && !contactId) return null;
  return (
    <section aria-label={t("Commesse")} className="space-y-1">
      <h4 className="text-xs font-medium text-muted-foreground">{t("Commesse")}</h4>
      {commesse.isLoading ? <p role="status" className="text-sm text-muted-foreground">{t("Caricamento…")}</p>
        : commesse.isError ? <p role="alert" className="text-sm text-destructive">{t("Commesse non lette. Riapri la scheda per riprovare.")}</p>
        : !commesse.data?.length ? <p className="text-sm text-muted-foreground">{t("Nessuna commessa collegata")}</p>
        : <ul className="divide-y">
            {commesse.data.slice(0, MASSIMO).map((c) => (
              <li key={c.id}>
                <Link to={`/azienda/ordini/${c.id}`} className="-mx-1 flex min-h-11 items-center gap-2 rounded-md px-1 py-1 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-slate-400" style={c.status?.color ? { backgroundColor: c.status.color } : undefined} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{c.description || c.order_code}</span>
                    <span className="block truncate text-xs text-muted-foreground">{[c.order_code, c.status?.name].filter(Boolean).join(" · ")}</span>
                  </span>
                </Link>
              </li>
            ))}
            {commesse.data.length > MASSIMO && <li className="pt-1 text-xs text-muted-foreground">{t("Ce ne sono altre nella scheda del cliente.")}</li>}
          </ul>}
    </section>
  );
}
