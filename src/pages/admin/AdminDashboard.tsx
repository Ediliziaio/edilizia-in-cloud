import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AdminReadPanel } from "@/components/admin/AdminReadPanel";
import { adminMoneySchema, adminCompaniesSchema, adminOutreachSchema, type AdminMoney as Soldi, type AdminOutreach as Outreach } from "@/lib/admin/dashboardPayloads";
import type { z } from "zod";
import { BriefingOperativo } from "@/components/admin/dashboard/BriefingOperativo";
import { ProductUsage } from "@/components/admin/dashboard/ProductUsage";
import { DashboardHeader } from "@/components/admin/dashboard/DashboardHeader";
import { DashboardSkeleton } from "@/components/admin/dashboard/DashboardSkeleton";

const CHIAVI = {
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
    <div className="space-y-6">
      <DashboardHeader
        title="Piattaforma"
        subtitle="Priorità, ricavi e utilizzo delle aziende"
        lastUpdatedAt={soldi.data?.calcolato_il && isValid(new Date(soldi.data.calcolato_il)) ? `Dati economici alle ${format(new Date(soldi.data.calcolato_il), "HH:mm", { locale: it })}` : null}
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

      <BriefingOperativo />

      <AdminReadPanel title="Riepilogo economico" error={soldi.error} fetching={soldi.isFetching} onRetry={() => void soldi.refetch()}>
        {soldi.data && <SoldiInUnaRiga s={soldi.data} />}
      </AdminReadPanel>

      <AdminReadPanel title="Attività aziende" error={aziende.error} fetching={aziende.isFetching} onRetry={() => void aziende.refetch()} skeletonClass="h-64">
        {aziende.data && <ProductUsage rows={aziende.data} measuredAt={aziende.dataUpdatedAt} canCreate={permissions.super_admin} />}
      </AdminReadPanel>

      <AdminReadPanel title="Outreach" error={outreach.error} fetching={outreach.isFetching} onRetry={() => void outreach.refetch()} skeletonClass="h-40">
        {outreach.data && <OutreachInCorso o={outreach.data} />}
      </AdminReadPanel>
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
      <p className={`text-2xl font-semibold tabular-nums leading-tight ${colori}`}>{valore}</p>
      {dettaglio && <p className="text-xs text-muted-foreground mt-0.5">{dettaglio}</p>}
    </>
  );
  if (to) {
    return (
      <Link to={to} className="block rounded-lg border bg-card p-3 transition-colors hover:bg-muted/50">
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
      <Intestazione titolo="Soldi" link={{ to: "/admin/fatturato", testo: "Fatturato" }} />
      <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
        <Tessera
          etichetta="Incassato al mese"
          valore={formatCurrency(s.mrr_incassato)}
          dettaglio={plurale(s.aziende_paganti, "azienda pagante", "aziende paganti")}
          to="/admin/fatturato"
        />
        <Tessera
          etichetta="Regalato a listino"
          valore={formatCurrency(s.a_listino_non_fatturato)}
          dettaglio={`${plurale(s.aziende_comped, "azienda", "aziende")} con piano concesso, al mese`}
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
          etichetta="Tool a costo, questo mese"
          valore={formatCurrency(s.tool_a_costo_mese)}
          dettaglio="Render, AI, email e WhatsApp dal 1° del mese"
          to="/admin/fatturato?vista=servizi-extra"
        />
      </div>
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
  return (
    <section className="space-y-2">
      <Intestazione titolo="Outreach a freddo" sottotitolo="quello che le campagne stanno facendo oggi" />
      <div className="grid gap-3 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center justify-between">
              <span className="flex items-center gap-2"><MessageCircle className="h-4 w-4 text-emerald-600" /> WhatsApp</span>
              <Link to="/admin/marketing/whatsapp-locale/campagne" className="text-xs font-normal text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
                {plurale(wa.campagne_in_corso, "campagna in corso", "campagne in corso")} <ArrowRight className="h-3 w-3" />
              </Link>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tessera etichetta="Inviati oggi" valore={wa.inviati_oggi} />
            <Tessera etichetta="Risposte oggi" valore={wa.risposte_oggi} dettaglio={`${wa.risposte_totali} in totale`} tono={wa.risposte_oggi > 0 ? "buono" : "neutro"} />
            <Tessera etichetta="In coda" valore={wa.in_coda.toLocaleString("it-IT")} />
            <Tessera
              etichetta="Numeri collegati"
              valore={`${wa.numeri_connessi}/${wa.numeri_totali}`}
              tono={wa.numeri_connessi < wa.numeri_totali ? "critico" : "buono"}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center justify-between">
              <span className="flex items-center gap-2"><Mail className="h-4 w-4 text-blue-600" /> Email</span>
              <Link to="/admin/marketing/email" className="text-xs font-normal text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
                {plurale(em.sequenze_attive, "sequenza attiva", "sequenze attive")} <ArrowRight className="h-3 w-3" />
              </Link>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tessera etichetta="Inviate oggi" valore={em.inviati_oggi} dettaglio={`${em.inviati_7g} negli ultimi 7 giorni`} />
            <Tessera etichetta="Risposte 7 giorni" valore={em.risposte_7g} tono={em.risposte_7g > 0 ? "buono" : "neutro"} />
            <Tessera etichetta="In coda" valore={em.in_coda.toLocaleString("it-IT")} />
            <Tessera
              etichetta="Caselle attive"
              valore={`${em.caselle_attive}/${em.caselle_totali}`}
              dettaglio={em.caselle_in_errore > 0 ? plurale(em.caselle_in_errore, "in errore", "in errore") : undefined}
              tono={em.caselle_in_errore > 0 ? "critico" : "buono"}
            />
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
