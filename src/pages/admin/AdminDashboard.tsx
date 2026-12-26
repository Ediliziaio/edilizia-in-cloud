import { lazy, Suspense, type ReactNode } from "react";
import { Collections, RevenueHistory } from "@/components/admin/dashboard/DashboardInsights";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { format, isValid } from "date-fns";
import { it } from "date-fns/locale";
import { ArrowRight, Building2, ChartNoAxesCombined, LayoutDashboard, Mail, MessageCircle, Sun, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { useAuth } from "@/contexts/AuthContext";
import { retryAuthorizedRead } from "@/lib/retryAuthorizedRead";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TabsContent } from "@/components/ui/tabs";
import { PaginaAzienda, PaginaIncorporata } from "@/components/shared/PaginaAzienda";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { AdminReadPanel } from "@/components/admin/AdminReadPanel";
import { adminMoneySchema, adminCompaniesSchema, adminOutreachSchema, type AdminMoney as Soldi, type AdminOutreach as Outreach } from "@/lib/admin/dashboardPayloads";
import type { z } from "zod";
import { BriefingOperativo } from "@/components/admin/dashboard/BriefingOperativo";
import { StatoPiattaforma } from "@/components/admin/dashboard/StatoPiattaforma";
import { segnalazioniKey } from "@/components/admin/platform-health/data";
import { saluteKey, useSalutePiattaforma } from "@/components/admin/platform-health/queries";
import { ProductUsage } from "@/components/admin/dashboard/ProductUsage";
import { DashboardSkeleton } from "@/components/admin/dashboard/DashboardSkeleton";

const SilvioAdminPage = lazy(() => import("@/pages/admin/SilvioAdminPage"));

const CHIAVI = {
  history: ["admin-home-history"],
  payments: ["admin-home-paid"],
  economics: ["admin-company-economics"],
  activation: ["admin-home-start"],
  soldi: ["admin-home-soldi"],
  aziende: ["admin-home-aziende"],
  outreach: ["admin-home-outreach"],
  briefing: ["admin-briefing-operativo"],
  salute: saluteKey,
  segnalazioni: segnalazioniKey,
};

async function rpc<T>(nome: string, schema: z.ZodType<T>, signal: AbortSignal): Promise<T> {
  const { data, error } = await supabase.rpc(nome as never).abortSignal(signal);
  if (error) throw error;
  return schema.parse(data);
}

const SEZIONI = [
  { id: "Panoramica", label: "Panoramica", icon: LayoutDashboard },
  { id: "Aziende", label: "Aziende", icon: Building2 },
  { id: "Economia", label: "Economia", icon: Wallet },
  { id: "Utilizzo", label: "Utilizzo", icon: ChartNoAxesCombined },
];
/** Il riepilogo del mattino, solo ai super admin. */
const SILVIO = { id: "Silvio", label: "Riepilogo di Silvio", icon: Sun };

/**
 * Home della piattaforma. Risponde a cinque domande, nell'ordine in cui il
 * founder se le fa la mattina: sta in piedi, cosa tocca a me, quanti soldi, chi sta
 * usando il prodotto, come va l'outreach. Prima erano 23 widget da SaaS con
 * migliaia di clienti; con 18 aziende dicevano lo stesso MRR sei volte.
 */
export default function AdminDashboard() {
  const { permissions, isLoading: permissionsLoading } = useSuperAdminPermissions();
  const { user, isLoading: authLoading } = useAuth();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const sezioni = permissions.super_admin ? [...SEZIONI, SILVIO] : SEZIONI;
  const view = (sezioni.find((item) => item.id === params.get("vista")) ?? SEZIONI[0]).id;
  const silvio = view === SILVIO.id;
  const home = view === "Panoramica";
  const enabled = !!user?.id && !authLoading && !permissionsLoading && permissions.can_view_platform_stats;

  const soldi = useQuery({ queryKey: [...CHIAVI.soldi, user?.id], enabled, retry: retryAuthorizedRead, queryFn: ({ signal }) => rpc("admin_home_soldi", adminMoneySchema, signal), staleTime: 5 * 60_000 });
  const aziende = useQuery({ queryKey: [...CHIAVI.aziende, user?.id], enabled, retry: retryAuthorizedRead, queryFn: ({ signal }) => rpc("admin_home_aziende", adminCompaniesSchema, signal), staleTime: 5 * 60_000 });
  const outreach = useQuery({ queryKey: [...CHIAVI.outreach, user?.id], enabled, retry: retryAuthorizedRead, queryFn: ({ signal }) => rpc("admin_home_outreach", adminOutreachSchema, signal), staleTime: 2 * 60_000 });

  if (authLoading || permissionsLoading) return <DashboardSkeleton />;
  if (!user?.id || !permissions.can_view_platform_stats) return <AccessDenied />;

  // Lo stato dei servizi sta tutto in Salute: qui resta l'avviso quando qualcosa non va.
  if (params.get("vista") === "Sistema") return <Navigate to="/admin/salute" replace />;

  const isRefreshing = soldi.isFetching || aziende.isFetching || outreach.isFetching;
  const aggiorna = () => Object.values(CHIAVI).forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));

  if (!silvio && soldi.isLoading && aziende.isLoading && outreach.isLoading) return <DashboardSkeleton />;

  const oraDati = (home || view === "Economia") && soldi.data?.calcolato_il && isValid(new Date(soldi.data.calcolato_il))
    ? `Dati alle ${format(new Date(soldi.data.calcolato_il), "HH:mm", { locale: it })}` : null;

  return (
    <PaginaAzienda
      titolo="Oggi"
      icona={LayoutDashboard}
      schede={{
        label: "Sezioni di Oggi",
        voci: sezioni,
        scelta: view,
        onCambia: (nome) => navigate(nome === "Panoramica" ? "/admin" : `/admin?vista=${nome}`),
      }}
      azioni={!silvio && <BottoneAggiorna inCorso={isRefreshing} onClick={aggiorna} />}
      nuovo={permissions.super_admin && !silvio ? { etichetta: "Nuova azienda", breve: "Nuova", onClick: () => navigate("/admin/aziende/nuova") } : undefined}
    >
      <TabsContent value={view} className="mt-0 space-y-3">
        {silvio && <PaginaIncorporata><Suspense fallback={<DashboardSkeleton />}><SilvioAdminPage /></Suspense></PaginaIncorporata>}
        {home && <CosaTocca>{(guastiGiaMostrati) => <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_17rem]">
          <BriefingOperativo rows={aziende.error ? undefined : aziende.data} measuredAt={aziende.dataUpdatedAt} guastiGiaMostrati={guastiGiaMostrati} />
          <nav aria-label="Accessi rapidi" className="overflow-hidden rounded-xl border bg-card">
            <h2 className="border-b px-4 py-2.5 text-sm font-semibold">Accessi rapidi</h2>
            <ul className="divide-y text-[13px] max-xl:grid max-xl:grid-cols-2 max-xl:divide-y-0">
              {([["Servizi e anomalie", "/admin/salute"], ["Sincronizzazioni", "/admin/salute?tab=sync"], ["Andamento ricavi", "/admin/cohort"], ...(permissions.super_admin ? [["Consumi per azienda", "/admin/consumi"]] : [])]).map(([label, to]) => (
                <li key={to}>
                  <Link to={to} className="flex items-center justify-between gap-2 px-4 py-2 font-medium hover:bg-muted/50 hover:text-primary">
                    <span className="truncate">{label}</span><ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>}</CosaTocca>}
        {(home || view === "Economia") && <>
          <AdminReadPanel title="Riepilogo economico" error={soldi.error} fetching={soldi.isFetching} onRetry={() => void soldi.refetch()} skeletonClass="h-12">
            {soldi.data && <SoldiInUnaRiga s={soldi.data} oraDati={oraDati} />}
          </AdminReadPanel>
          {permissions.billing_read && <RevenueHistory userId={user.id} />}
          {view === "Economia" && permissions.billing_read && <Collections userId={user.id} />}
        </>}
        {!silvio && (
          <AdminReadPanel title="Attività aziende" error={aziende.error} fetching={aziende.isFetching} onRetry={() => void aziende.refetch()} skeletonClass="h-64">
            {aziende.data && <ProductUsage key={view} rows={aziende.data} measuredAt={aziende.dataUpdatedAt} canCreate={permissions.super_admin} mode={view} />}
          </AdminReadPanel>
        )}
        {home && (
          <AdminReadPanel title="Outreach" error={outreach.error} fetching={outreach.isFetching} onRetry={() => void outreach.refetch()} skeletonClass="h-40">
            {outreach.data && <OutreachInCorso o={outreach.data} />}
          </AdminReadPanel>
        )}
      </TabsContent>
    </PaginaAzienda>
  );
}

/** La salute si legge solo dove si mostra: nelle altre sezioni non parte nessuna richiesta. */
function CosaTocca({ children }: { children: (guastiGiaMostrati: boolean) => ReactNode }) {
  const lettura = useSalutePiattaforma(5 * 60_000);
  return <>
    <StatoPiattaforma lettura={lettura} />
    {children(lettura.problemi.some((p) => p.id === "job-guasti" || p.id === "job-fermi" || p.id === "job-tutti-fermi"))}
  </>;
}

function plurale(n: number, uno: string, tanti: string) {
  return `${n} ${n === 1 ? uno : tanti}`;
}

function SoldiInUnaRiga({ s, oraDati }: { s: Soldi; oraDati: string | null }) {
  return (
    <NumeriPagina titolo="Abbonamenti e costi" icona={Wallet} destra={oraDati && <span className="text-[11px] text-muted-foreground">{oraDati}</span>} numeri={[
      { nome: "Ricavi ricorrenti mensili", valore: formatCurrency(s.mrr_incassato), spiega: plurale(s.aziende_paganti, "azienda pagante", "aziende paganti"), to: "/admin/fatturato" },
      {
        nome: "Proiezione annua", valore: formatCurrency(s.mrr_incassato * 12),
        spiega: `${formatCurrency(s.mrr_incassato)} al mese per 12 mesi: la stima assume che i piani Stripe attivi a pagamento restino invariati. Costi dei servizi esclusi; gli incassi effettivi possono variare`,
      },
      { nome: "Listino non fatturato", valore: formatCurrency(s.a_listino_non_fatturato), spiega: `${plurale(s.aziende_comped, "azienda", "aziende")} attive o gratuite, al mese`, to: "/admin/aziende?revenue=complimentary" },
      {
        // Conta tutte le posizioni di v_insoluti (fatture aperte scadute, carte rifiutate, solleciti), non solo le carte rifiutate.
        nome: "Insoluti", valore: s.insoluti_n > 0 ? formatCurrency(s.insoluti_totale) : "Nessuno",
        spiega: s.insoluti_n > 0 ? plurale(s.insoluti_n, "azienda con pagamenti non saldati", "aziende con pagamenti non saldati") : "Nessun pagamento in sospeso",
        tono: s.insoluti_n > 0 ? "critico" : "neutro", to: "/admin/insoluti",
      },
      { nome: "Costi servizi · mese", valore: formatCurrency(s.tool_a_costo_mese), spiega: "Render, AI, email e WhatsApp dal 1° del mese a oggi", to: "/admin/fatturato?vista=servizi-extra" },
    ]} />
  );
}

function OutreachInCorso({ o }: { o: Outreach }) {
  const wa = o.whatsapp;
  const em = o.email;
  const number = new Intl.NumberFormat("it-IT", { useGrouping: "always" });
  const offline = Math.max(0, wa.numeri_totali - wa.numeri_connessi);
  const channels = [
    {
      name: "WhatsApp", icon: MessageCircle, color: "text-emerald-600 dark:text-emerald-300",
      href: "/admin/marketing/whatsapp-locale/campagne",
      activity: plurale(wa.campagne_in_corso, "campagna in corso", "campagne in corso"),
      sent: wa.inviati_oggi, queue: wa.in_coda,
      replies: number.format(wa.risposte_oggi)+" oggi", detail: number.format(wa.risposte_totali)+" totali",
      connected: wa.numeri_connessi, total: wa.numeri_totali, unit: "numeri collegati",
      warning: offline ? plurale(offline,"scollegato","scollegati") : "",
    },
    {
      name: "Email", icon: Mail, color: "text-blue-600 dark:text-blue-300",
      href: "/admin/marketing/email",
      activity: plurale(em.sequenze_attive, "sequenza attiva", "sequenze attive"),
      sent: em.inviati_oggi, queue: em.in_coda,
      replies: number.format(em.risposte_7g)+" in 7 giorni", detail: number.format(em.inviati_7g)+" inviate in 7 giorni",
      connected: em.caselle_attive, total: em.caselle_totali, unit: "caselle attive",
      warning: em.caselle_in_errore ? em.caselle_in_errore+" in errore" : "",
    },
  ];
  return (
    <section aria-label="Campagne in uscita" className="overflow-hidden rounded-xl border bg-card">
      <h2 className="border-b px-4 py-2.5 text-sm font-semibold">Campagne in uscita</h2>
      <Table aria-label="Campagne in uscita per canale" className="whitespace-nowrap text-[13px] tabular-nums [&_td]:px-4 [&_td]:py-2 [&_th]:h-9 [&_th]:px-4 [&_th]:text-xs">
        <TableHeader>
          <TableRow>
            <TableHead>Canale</TableHead>
            <TableHead>In corso</TableHead>
            <TableHead className="text-right">Invii oggi</TableHead>
            <TableHead className="text-right">In coda</TableHead>
            <TableHead>Risposte</TableHead>
            <TableHead>Totali</TableHead>
            <TableHead>Collegamenti</TableHead>
            <TableHead><span className="sr-only">Apri</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {channels.map(({ icon: Icon, ...c }) => (
            <TableRow key={c.name}>
              <TableCell>
                <Link to={c.href} className="inline-flex items-center gap-2 font-semibold hover:underline">
                  <Icon className={`size-4 ${c.color}`} aria-hidden="true" />{c.name}
                </Link>
              </TableCell>
              <TableCell className="text-muted-foreground">{c.activity}</TableCell>
              <TableCell className="text-right font-semibold">{number.format(c.sent)}</TableCell>
              <TableCell className="text-right">{number.format(c.queue)}</TableCell>
              <TableCell className="font-medium">{c.replies}</TableCell>
              <TableCell className="text-muted-foreground">{c.detail}</TableCell>
              <TableCell>
                {c.total ? `${c.connected}/${c.total} ${c.unit}` : "Da configurare"}
                {c.warning && <span className="ml-2 font-medium text-orange-700 dark:text-orange-300">{c.warning}</span>}
              </TableCell>
              <TableCell className="text-right">
                <Link to={c.href} aria-label={`Apri ${c.name}`} className="inline-flex rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-primary"><ArrowRight className="size-4" aria-hidden="true" /></Link>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}
