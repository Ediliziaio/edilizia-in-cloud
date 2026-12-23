import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { Interlocutore } from "@/lib/conversazioni/aziendali";
import { Iniziali } from "./CelleAttivita";
import { FinestraLavoro } from "./FinestraLavoro";

const Thread = lazy(() => import("@/components/conversazioni/ConversazioniAziendali").then(m => ({ default: m.ConversazioniAziendali })));
const chiave = (x: Interlocutore) => x.tipo + ":" + x.id;

/** Cliente e fornitori della commessa collegata: si scrive a loro senza uscire dall'attività. */
export default function TaskExternal({ company, id }: { company: string; id: string }) {
  const t = useT(), { user, role, effectiveCompany } = useAuth(), p = usePermissions();
  const [chosen, setChosen] = useState("");
  const admin = role === "company_admin" && p.isAdmin;
  const enabled = !!user && effectiveCompany?.id === company && !p.isLoading && !p.solaLettura && (admin || p.canViewOrders);
  const q = useQuery({
    queryKey: ["task-external", company, user?.id, role, id, p.canManageSuppliers, p.canViewOrders],
    enabled,
    gcTime: 0,
    retry: false,
    meta: { silent: true },
    refetchInterval: 30000,
    queryFn: async () => {
      const { data: raw, error } = await supabase.from("tasks").select("order_id,source_kind,source_id")
        .eq("company_id", company).eq("id", id).single();
      if (error) throw error;
      const task = raw as unknown as { order_id: string | null; source_id: string | null; source_kind: string | null };
      const persone: Interlocutore[] = [];
      const collegata = !!task.order_id || task.source_kind === "purchase_orders";
      if (task.order_id) {
        const { data: order, error } = await supabase.from("orders").select("customer_id")
          .eq("company_id", company).eq("id", task.order_id).is("deleted_at", null).maybeSingle();
        if (error) throw error;
        if (order?.customer_id) {
          const { data: c, error } = await supabase.from("profiles").select("id,first_name,last_name,email,business_name")
            .eq("id", order.customer_id).eq("company_id", company).is("deleted_at", null).maybeSingle();
          if (error) throw error;
          if (c) persone.push({
            tipo: "cliente", id: c.id, email: c.email,
            nome: c.business_name || [c.first_name, c.last_name].filter(Boolean).join(" ") || t("Cliente"),
          });
        }
      }
      if ((admin || p.canManageSuppliers) && collegata) {
        let po = supabase.from("purchase_orders").select("supplier_id").eq("company_id", company).neq("status", "annullato");
        if (task.source_kind === "purchase_orders" && task.source_id) po = po.eq("id", task.source_id);
        else if (task.order_id) po = po.eq("order_id", task.order_id);
        else return { persone, collegata };
        const { data, error } = await po;
        if (error) throw error;
        const ids = [...new Set(data.flatMap(v => (v.supplier_id ? [v.supplier_id] : [])))];
        if (ids.length) {
          const { data: list, error } = await supabase.from("suppliers").select("id,name,email,email_ordini")
            .eq("company_id", company).in("id", ids).eq("is_active", true);
          if (error) throw error;
          for (const s of list) persone.push({ tipo: "fornitore", id: s.id, nome: s.name, email: s.email_ordini || s.email });
        }
      }
      return { persone, collegata };
    },
  });
  if (!enabled) return <p className="text-sm text-muted-foreground">{p.isLoading ? t("Caricamento…") : t("Accesso non disponibile")}</p>;
  if (q.isError) return <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 px-3 py-2 text-sm">
    {t("Non riesco a leggere cliente e fornitori.")}
    <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>{t("Riprova")}</Button>
  </div>;
  if (q.isPending) return <div role="status" aria-label={t("Caricamento…")} className="space-y-3 py-1">
    {[1, 2].map(n => <div key={n} className="h-9 animate-pulse rounded bg-muted" />)}
  </div>;
  const { persone, collegata } = q.data;
  const person = persone.find(x => chiave(x) === chosen);
  return <div className="space-y-2 text-sm">
    {persone.length ? <>
      <p className="text-muted-foreground">{t("Scrivi al cliente o a un fornitore: questi messaggi restano separati dai commenti interni.")}</p>
      <ul className="divide-y border-y">
        {persone.map(x => <li key={chiave(x)}>
          <button type="button" onClick={() => setChosen(chiave(x))}
            className="flex min-h-12 w-full items-center gap-3 rounded-lg px-1 text-start hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
            <Iniziali nome={x.nome} className="size-7" />
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{x.nome}</span>
              <span className="block truncate text-xs text-muted-foreground">{[t(x.tipo === "cliente" ? "Cliente" : "Fornitore"), x.email].filter(Boolean).join(" · ")}</span></span>
            <ChevronRight size={16} aria-hidden className="shrink-0 text-muted-foreground rtl:rotate-180" />
          </button>
        </li>)}
      </ul>
    </> : <>
      <p className="font-medium">{t("Nessun cliente o fornitore collegato")}</p>
      <p className="text-muted-foreground">{collegata
        ? t("La commessa collegata non ha ancora un cliente o un ordine a un fornitore.")
        : t("Collega l’attività a una commessa: qui compaiono il cliente e i fornitori, e puoi scrivere a loro.")}</p>
    </>}
    {person && <FinestraLavoro alta titolo={t("Conversazioni") + " · " + person.nome} chiudi={() => setChosen("")}>
      <div className="flex h-full min-h-0 flex-col">
        <Suspense fallback={<p role="status" className="p-4 text-sm text-muted-foreground">{t("Caricamento…")}</p>}>
          <Thread key={chosen} companyId={company} iniziale={person} soloFilo onIndietro={() => setChosen("")} />
        </Suspense>
      </div>
    </FinestraLavoro>}
  </div>;
}
