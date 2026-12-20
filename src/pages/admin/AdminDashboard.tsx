import { Collections, SystemPanel, RevenueHistory } from "@/components/admin/dashboard/DashboardInsights";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { format, isValid } from "date-fns";
import { it } from "date-fns/locale";
import { ArrowRight, Mail, MessageCircle, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { useAuth } from "@/contexts/AuthContext";
import { retryAuthorizedRead } from "@/lib/retryAuthorizedRead";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { Button } from "@/components/ui/button";

import { AdminReadPanel } from "@/components/admin/AdminReadPanel";
import { adminMoneySchema, adminCompaniesSchema, adminOutreachSchema, type AdminMoney as Soldi, type AdminOutreach as Outreach } from "@/lib/admin/dashboardPayloads";
import type { z } from "zod";
import { BriefingOperativo } from "@/components/admin/dashboard/BriefingOperativo";
import { ProductUsage } from "@/components/admin/dashboard/ProductUsage";
import { DashboardHeader } from "@/components/admin/dashboard/DashboardHeader";
import { DashboardSkeleton } from "@/components/admin/dashboard/DashboardSkeleton";

const CHIAVI = {
  history: ["admin-home-history"],
  payments: ["admin-home-paid"],
  system: ["admin-home-health"],
  economics: ["admin-company-economics"],
  activation: ["admin-home-start"],
  soldi: ["admin-home-soldi"],
  aziende: ["admin-home-aziende"],
  outreach: ["admin-home-outreach"],
  briefing: ["admin-briefing-operativo"],
};

async function rpc<T>(nome: string, schema: z.ZodType<T>, signal: AbortSignal): Promise<T> {
  const { data, error } = await supabase.rpc(nome as never).abortSignal(signal);
  if (error) throw error;
  return schema.parse(data);
}



/**
 * Home della piattaforma. Risponde a quattro domande, nell'ordine in cui il
 * founder se le fa la mattina: cosa devo fare oggi, quanti soldi, chi sta
 * usando il prodotto, come va l'outreach. Prima erano 23 widget da SaaS con
 * migliaia di clienti; con 18 aziende dicevano lo stesso MRR sei volte.
 */
export default function AdminDashboard() {
  const { permissions, isLoading: permissionsLoading } = useSuperAdminPermissions();
  const { user, isLoading: authLoading } = useAuth();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const sections = ["Panoramica","Aziende","Economia","Utilizzo","Sistema"];
  const view = sections.find(item=>item===params.get("vista")) ?? sections[0];
  const home = view === "Panoramica";
  const enabled = !!user?.id && !authLoading && !permissionsLoading && permissions.can_view_platform_stats;

  const soldi = useQuery({ queryKey: [...CHIAVI.soldi, user?.id], enabled, retry: retryAuthorizedRead, queryFn: ({ signal }) => rpc("admin_home_soldi", adminMoneySchema, signal), staleTime: 5 * 60_000 });
  const aziende = useQuery({ queryKey: [...CHIAVI.aziende, user?.id], enabled, retry: retryAuthorizedRead, queryFn: ({ signal }) => rpc("admin_home_aziende", adminCompaniesSchema, signal), staleTime: 5 * 60_000 });
  const outreach = useQuery({ queryKey: [...CHIAVI.outreach, user?.id], enabled, retry: retryAuthorizedRead, queryFn: ({ signal }) => rpc("admin_home_outreach", adminOutreachSchema, signal), staleTime: 2 * 60_000 });

  if (authLoading || permissionsLoading) return <DashboardSkeleton />;
  if (!user?.id || !permissions.can_view_platform_stats) return <AccessDenied />;

  const isRefreshing = soldi.isFetching || aziende.isFetching || outreach.isFetching;
  const aggiorna = () => Object.values(CHIAVI).forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));

  if (soldi.isLoading && aziende.isLoading && outreach.isLoading) return <DashboardSkeleton />;

  return (
    <div className="space-y-4 pb-6">
      <DashboardHeader
        title={view}
        subtitle={({Aziende:"Stati, piani e prime attività",Economia:"Abbonamenti, incassi e costi dei servizi",Utilizzo:"Accessi e documenti creati dalle aziende",Sistema:"Disponibilità, errori e campagne"} as Record<string,string>)[view] ?? "Priorità, ricavi e utilizzo delle aziende"}
        lastUpdatedAt={(home || view==="Economia") && soldi.data?.calcolato_il && isValid(new Date(soldi.data.calcolato_il)) ? `Dati economici alle ${format(new Date(soldi.data.calcolato_il), "HH:mm", { locale: it })}` : null}
        isRefreshing={isRefreshing}
        onRefresh={aggiorna}
      >
        {/* Nell'hero navy i link ereditano il bianco: il bottone chiaro vuole il suo colore. */}
        {permissions.super_admin && <Button asChild variant="outline" size="sm" className="gap-2 text-foreground hover:text-foreground">
          <Link to="/admin/aziende/nuova">
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">Nuova azienda</span>
          </Link>
        </Button>}
      </DashboardHeader>



      <nav aria-label="Sezioni dashboard" className="flex gap-1 overflow-x-auto rounded-xl border bg-card p-1">
        {sections.map(item=><Link key={item} to={item===sections[0]?"/admin":"/admin?vista="+item} aria-current={view===item?"page":undefined} className="rounded-lg px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-muted aria-[current=page]:bg-slate-900 aria-[current=page]:text-white">{item}</Link>)}
      </nav>
      {(home || view==="Economia") && <>
      <AdminReadPanel title="Riepilogo economico" error={soldi.error} fetching={soldi.isFetching} onRetry={() => void soldi.refetch()}>
        {soldi.data && <SoldiInUnaRiga s={soldi.data} />}

      </AdminReadPanel>

      {permissions.billing_read && <RevenueHistory userId={user.id} />}
      {view==="Economia" && permissions.billing_read && <Collections userId={user.id}/>}
      </>}
      {view==="Sistema" && <SystemPanel userId={user.id}/>}
      {(home || view==="Sistema") && <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <BriefingOperativo rows={aziende.error ? undefined : aziende.data} measuredAt={aziende.dataUpdatedAt} />
        <aside className="rounded-xl border bg-card p-4 shadow-sm">
          <h2 className="text-sm font-semibold">Accessi rapidi</h2>
          <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
            {([["Servizi e anomalie","/admin/salute"],["Sincronizzazioni","/admin/sync-logs"],...(home ? [["Andamento ricavi","/admin/cohort"]] : [["Processi pianificati","/admin/salute?tab=job"]]),...(permissions.super_admin ? [["Consumi per azienda","/admin/consumi"]] : [])]).map(([label,to]) =>
              <Link key={to} to={to} className="flex min-h-16 items-center justify-between gap-2 rounded-lg bg-muted/50 p-3 font-medium hover:bg-primary/10 hover:text-primary">{label}<ArrowRight className="size-4 text-muted-foreground" /></Link>)}
          </div>

        </aside>
      </div>}
      {view!=="Sistema" &&
      <AdminReadPanel title="Attività aziende" error={aziende.error} fetching={aziende.isFetching} onRetry={() => void aziende.refetch()} skeletonClass="h-64">
        {aziende.data && <ProductUsage key={view} rows={aziende.data} measuredAt={aziende.dataUpdatedAt} canCreate={permissions.super_admin} mode={view} />}
      </AdminReadPanel>}

      {(home || view==="Sistema") && <AdminReadPanel title="Outreach" error={outreach.error} fetching={outreach.isFetching} onRetry={() => void outreach.refetch()} skeletonClass="h-40">
        {outreach.data && <OutreachInCorso o={outreach.data} />}
      </AdminReadPanel>}
    </div>
  );
}

function Tessera({
  etichetta, valore, dettaglio, tono = "neutro", to,
}: {
  etichetta: string; valore: string | number; dettaglio?: string;
  tono?: "neutro" | "buono" | "attenzione" | "critico";
  /** Se c'è, la tessera intera porta alla pagina di dettaglio. */
  to?: string;
}) {
  const colori = {
    neutro: "text-foreground",
    buono: "text-emerald-600 dark:text-emerald-400",
    attenzione: "text-amber-600 dark:text-amber-400",
    critico: "text-destructive",
  }[tono];
  const contenuto = (
    <>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{etichetta}</p>
      <p className={`text-lg lg:text-2xl font-semibold tracking-tight tabular-nums leading-tight ${colori}`}>{valore}</p>
      {dettaglio && <p className="text-xs text-muted-foreground mt-0.5">{dettaglio}</p>}
    </>
  );
  if (to) {
    return (
      <Link to={to} className="block rounded-xl border bg-card p-3 shadow-sm transition-colors hover:border-primary/50 hover:bg-muted/40">
        {contenuto}
      </Link>
    );
  }
  return <div className="rounded-lg border bg-card p-3">{contenuto}</div>;
}

function plurale(n: number, uno: string, tanti: string) {
  return `${n} ${n === 1 ? uno : tanti}`;
}

function SoldiInUnaRiga({ s }: { s: Soldi }) {
  return (
    <section className="space-y-2">
      <Intestazione titolo="Abbonamenti e costi" link={{ to: "/admin/fatturato", testo: "Fatturato" }} />
      <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
        <Tessera
          etichetta="Ricavi ricorrenti mensili"
          valore={formatCurrency(s.mrr_incassato)}
          dettaglio={plurale(s.aziende_paganti, "azienda pagante", "aziende paganti")}
          to="/admin/fatturato"
        />
        <Tessera
          etichetta="Listino non fatturato"
          valore={formatCurrency(s.a_listino_non_fatturato)}
          dettaglio={`${plurale(s.aziende_comped, "azienda", "aziende")} attive o gratuite · al mese`}
          to="/admin/aziende?revenue=complimentary"
        />
        <Tessera
          etichetta="Insoluti"
          valore={s.insoluti_n > 0 ? formatCurrency(s.insoluti_totale) : "Nessuno"}
          // Conta tutte le posizioni di v_insoluti (fatture aperte scadute, carte
          // rifiutate, solleciti), non solo le carte rifiutate.
          dettaglio={s.insoluti_n > 0 ? plurale(s.insoluti_n, "azienda con pagamenti non saldati", "aziende con pagamenti non saldati") : "Nessun pagamento in sospeso"}
          tono={s.insoluti_n > 0 ? "critico" : "buono"}
          to="/admin/insoluti"
        />
        <Tessera
          etichetta="Costi servizi · mese"
          valore={formatCurrency(s.tool_a_costo_mese)}
          dettaglio="Render, AI, email e WhatsApp dal 1° del mese"
          to="/admin/fatturato?vista=servizi-extra"
        />
      </div>
      <details className="group rounded-lg border bg-card text-xs">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-4 py-2 focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
          <span className="font-medium">Proiezione annua dei canoni Stripe</span>
          <strong className="text-sm tabular-nums">{formatCurrency(s.mrr_incassato * 12)}</strong>
          <span className="ml-auto text-primary group-open:hidden">Come si calcola ▾</span>
          <span className="ml-auto hidden text-primary group-open:inline">Chiudi dettagli ▴</span>
        </summary>
        <div className="grid gap-3 border-t bg-muted/30 px-4 py-3 leading-5 text-muted-foreground sm:grid-cols-2">
          <p><strong className="block text-foreground">{formatCurrency(s.mrr_incassato)} al mese × 12 mesi</strong>La stima assume che i piani Stripe attivi a pagamento restino invariati. Gli incassi effettivi possono variare.</p>
          <p><strong className="block text-foreground">Costi dei servizi esclusi dalla proiezione</strong>Il riquadro dei costi mostra solo i consumi dal primo giorno del mese a oggi.</p>
        </div>
      </details>
    </section>
  );
}

function Intestazione({ titolo, sottotitolo, link }: { titolo: string; sottotitolo?: string; link?: { to: string; testo: string } }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <div className="flex items-baseline gap-2">
        <h2 className="text-sm font-semibold">{titolo}</h2>
        {sottotitolo && <span className="text-xs text-muted-foreground">{sottotitolo}</span>}
      </div>
      {link && (
        <Link to={link.to} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          {link.testo} <ArrowRight className="h-3 w-3" />
        </Link>
      )}
    </div>
  );
}

function OutreachInCorso({ o }: { o: Outreach }) {
  const wa = o.whatsapp;
  const em = o.email;
  const number = new Intl.NumberFormat("it-IT", { useGrouping: "always" });
  const offline = Math.max(0, wa.numeri_totali - wa.numeri_connessi);
  const channels = [
    {
      name: "WhatsApp", icon: MessageCircle, color: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      href: "/admin/marketing/whatsapp-locale/campagne",
      activity: plurale(wa.campagne_in_corso, "campagna in corso", "campagne in corso"),
      sent: wa.inviati_oggi, queue: wa.in_coda,
      replies: number.format(wa.risposte_oggi)+" oggi", detail: number.format(wa.risposte_totali)+" totali",
      connected: wa.numeri_connessi, total: wa.numeri_totali, unit: "numeri collegati",
      warning: offline ? plurale(offline,"scollegato","scollegati") : "",
    },
    {
      name: "Email", icon: Mail, color: "bg-blue-500/10 text-blue-700 dark:text-blue-300",
      href: "/admin/marketing/email",
      activity: plurale(em.sequenze_attive, "sequenza attiva", "sequenze attive"),
      sent: em.inviati_oggi, queue: em.in_coda,
      replies: number.format(em.risposte_7g)+" in 7 giorni", detail: number.format(em.inviati_7g)+" inviate in 7 giorni",
      connected: em.caselle_attive, total: em.caselle_totali, unit: "caselle attive",
      warning: em.caselle_in_errore ? em.caselle_in_errore+" in errore" : "",
    },
  ];
  return (
    <section aria-label="Campagne in uscita" className="space-y-2">
      <Intestazione titolo="Campagne in uscita" sottotitolo="WhatsApp ed email" />
      <div className="overflow-hidden rounded-xl border bg-card text-xs tabular-nums">
        <div className="hidden grid-cols-[1.4fr_.8fr_1fr_.8fr_1.7fr_2rem] items-center gap-3 bg-muted/50 px-4 py-2 font-medium text-muted-foreground lg:grid">
          <span>Canale</span><span>Invii oggi</span><span>Risposte</span><span>In coda</span><span>Collegamenti</span>
        </div>
        {channels.map(({icon: Icon,...c})=>(
          <Link key={c.name} to={c.href} className="grid grid-cols-3 items-center gap-3 border-t px-4 py-3 hover:bg-muted/40 lg:grid-cols-[1.4fr_.8fr_1fr_.8fr_1.7fr_2rem]">
            <div className="col-span-3 flex items-center gap-2 lg:col-span-1">
              <span className={"rounded-lg p-2 "+c.color}><Icon className="size-4"/></span>
              <div><strong>{c.name}</strong><p className="text-muted-foreground">{c.activity}</p></div>
            </div>
            <div><p className="text-muted-foreground lg:hidden">Invii oggi</p><strong>{number.format(c.sent)}</strong></div>
            <div><p className="text-muted-foreground lg:hidden">Risposte</p><strong>{c.replies}</strong><p className="text-[11px] text-muted-foreground">{c.detail}</p></div>
            <div><p className="text-muted-foreground lg:hidden">In coda</p><strong>{number.format(c.queue)}</strong></div>
            <div className="col-span-2 flex flex-wrap items-center gap-2 lg:col-span-1">
              <span>{c.total ? c.connected+"/"+c.total+" "+c.unit : "Da configurare"}</span>
              {c.warning && <span className="rounded-full bg-amber-500/10 px-2 py-1 font-medium text-amber-800 dark:text-amber-300">{c.warning}</span>}
            </div>
            <ArrowRight className="size-4 justify-self-end text-muted-foreground"/>
          </Link>
        ))}
      </div>
    </section>
  );
}
