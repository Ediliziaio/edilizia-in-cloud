/**
 * AdminFatturatoHub — pagina hub per tutta l'area Fatturato (Superadmin)
 *
 * Una pagina sola al posto delle cinque voci di menu di prima (Revenue, Piani, Fatture, Promo, Dunning),
 * con la cornice dell'area azienda: titolo e comandi, schede, numeri per canale, contenuto della scheda.
 */
import { monthlyMrrSeries, formatMrrAxis, type MrrSnapshot } from "@/lib/adminRevenueHistory";
import { lazy, Suspense } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Wallet, LineChart as LineChartIcon, Package as PackageIcon, CreditCard, FileText, Ticket, Settings2, AlertCircle, Sparkles } from "lucide-react";
import { ResponsiveContainer, ComposedChart, CartesianGrid, XAxis, YAxis, Bar, Line, Tooltip as RechartsTooltip } from "recharts";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { TabsContent } from "@/components/ui/tabs";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { useAndamentoCanoni } from "@/hooks/superadmin/useAndamentoCanoni";
import { useConfrontoRicavi, useDaIncassare, variazioneSu } from "@/hooks/superadmin/useConfrontoRicavi";
import { Avviso } from "@/components/admin/ai-shared/Pezzi";
import { formatInsolutiEuro } from "@/lib/adminInsoluti";
import { formatDateIt } from "@/lib/formatters";
import { incassatoNelMese, type Pagamento } from "@/components/admin/settings/contiServizi";
import { getAdminRevenueBreakdown, isRevenueEligibleCompany, applyPlanPriceOverride, ADMIN_REVENUE_COMPANY_SELECT, type AdminRevenueCompanyLike } from "@/lib/adminRevenue";

// Tutte le pagine sono lazy-loaded — solo il tab attivo paga il bundle cost.
const AdminRevenueDashboard = lazy(() => import("@/pages/admin/AdminRevenueDashboard"));
const ServiziFatturatoTab = lazy(() => import("@/components/admin/fatturato/ServiziFatturatoTab").then((m) => ({ default: m.ServiziFatturatoTab })));
const SubscriptionPlans = lazy(() => import("@/pages/admin/SubscriptionPlans"));
const AdminInvoiceHistory = lazy(() => import("@/pages/admin/AdminInvoiceHistory"));
const PromoCodes = lazy(() => import("@/pages/admin/PromoCodes"));
const AdminDunningConfig = lazy(() => import("@/pages/admin/AdminDunningConfig"));

type FatturatoTab = "revenue" | "servizi" | "piani" | "fatture" | "promo" | "dunning";

/** Le schede che nel menu stanno sotto un'altra voce, col titolo che prendono. */
const DA_SOLE: Partial<Record<FatturatoTab, string>> = { piani: "Piani", promo: "Codici promo", dunning: "Solleciti" };

const VALID_TABS: readonly FatturatoTab[] = ["revenue", "servizi", "piani", "fatture", "promo", "dunning"];

function isValidTab(value: string | null): value is FatturatoTab {
  return value != null && (VALID_TABS as readonly string[]).includes(value);
}

const fmtCurrency = (n: number) =>
  n.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" });

/** Riepilogo top-level fatturato — versione "leggera" del dashboard revenue. */
function useFatturatoSnapshot() {
  return useQuery({
    queryKey: ["admin-fatturato-snapshot", "monthly-v2"],
    queryFn: async () => {
      const since = new Date();
      since.setDate(1);
      since.setMonth(since.getMonth() - 11);
      const fromDate = `${since.getFullYear()}-${String(since.getMonth() + 1).padStart(2, "0")}-01`;
      const oggi = new Date();
      const inizioMese = new Date(oggi.getFullYear(), oggi.getMonth(), 1);
      const meseCorrente = `${oggi.getFullYear()}-${String(oggi.getMonth() + 1).padStart(2, "0")}`;
      const [subsRes, snapshotsRes, serviziRes, extraRes] = await Promise.all([
        // Stessa select e stessa regola dell'elenco Aziende (KPI «MRR pagante»):
        // niente azienda di piattaforma, niente cancellate, prezzo custom dove c'è.
        supabase
          .from("companies")
          .select(ADMIN_REVENUE_COMPANY_SELECT)
          .eq("is_platform_admin_company", false)
          .is("deleted_at", null),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (supabase as any)
          .from("mrr_snapshots")
          .select("data, mrr_stripe_cents, mrr_interno_cents, aziende_attive_stripe")
          .gte("data", fromDate)
          .order("data", { ascending: false })
          .limit(400),
        // Canale «Servizi»: incassato del mese dai clienti-servizio.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (supabase as any)
          .from("aedix_service_payments")
          .select("importo,data")
          // Conta quando i soldi sono entrati, anche se il mese di competenza è un altro.
          .gte("data", `${meseCorrente}-01`)
          .limit(5000),
        // Canali «Add-on» (SMS, WhatsApp, email) e «Render e AI»: ricavo del mese.
        supabase.rpc("get_extra_services_economics" as never, {
          _from: inizioMese.toISOString(),
          _to: oggi.toISOString(),
        } as never),
      ]);

      if (subsRes.error) throw subsRes.error;
      const companies = applyPlanPriceOverride((subsRes.data ?? []) as AdminRevenueCompanyLike[]);
      const breakdown = getAdminRevenueBreakdown(companies);
      const paidCompanies = companies.filter(isRevenueEligibleCompany);
      const mrr = breakdown.mrr;
      const arr = mrr * 12;
      const arpu = breakdown.payingCompanies > 0 ? mrr / breakdown.payingCompanies : 0;

      // Chart: ultimi 12 mesi di MRR snapshot (cents → euros).
      // Un errore qui NON è fatale (i KPI vengono da subsRes) ma nemmeno
      // silente: prima finiva mascherato da "Nessun snapshot MRR disponibile"
      // come fosse un dato reale.
      const chartError = !!snapshotsRes.error;
      const chart = monthlyMrrSeries((snapshotsRes.data ?? []) as MrrSnapshot[]);

      // I canali secondari non fermano la pagina: se una fonte non risponde la
      // voce dice «n.d.» invece di mostrare 0 € come fosse vero.
      const serviziMese = serviziRes.error
        ? null
        : incassatoNelMese((serviziRes.data ?? []) as Pagamento[], meseCorrente);
      const extra = extraRes.error
        ? null
        : ((extraRes.data as unknown as { servizi?: { key: string; revenue: number | null }[] } | null)?.servizi ?? []);
      const ricavoDi = (chiavi: string[]) =>
        extra == null ? null : extra.filter((x) => chiavi.includes(x.key)).reduce((t, x) => t + (Number(x.revenue) || 0), 0);

      return {
        mrr,
        arr,
        serviziMese,
        addonMese: ricavoDi(["sms", "whatsapp", "email"]),
        renderAiMese: ricavoDi(["render", "ai"]),
        arpu,
        payingCount: breakdown.payingCompanies,
        totalCompanies: breakdown.totalCompanies,
        accessActiveCompanies: breakdown.accessActiveCompanies,
        paidCount: paidCompanies.length,
        excludedMrr: breakdown.excludedMrr,
        chart,
        chartError,
      };
    },
    staleTime: 5 * 60_000,
  });
}

export default function AdminFatturatoHub() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { permissions } = useSuperAdminPermissions();
  const { data: snapshot, isLoading, isError, refetch, isFetching } = useFatturatoSnapshot();
  const { data: andamento } = useAndamentoCanoni(permissions.billing_read);
  const { data: prima } = useConfrontoRicavi(permissions.billing_read);
  const insoluti = useDaIncassare(permissions.billing_read);
  const queryClient = useQueryClient();
  // «Aggiorna» ricarica il riepilogo e anche i dati del tab Ricavi sotto.
  const aggiorna = () => {
    void refetch();
    void queryClient.invalidateQueries({ queryKey: ["admin-fatturato-snapshot", "mese-scorso"] });
    void queryClient.invalidateQueries({ queryKey: ["admin-andamento-canoni"] });
    void insoluti.refetch();
    void queryClient.invalidateQueries({ queryKey: ["admin-revenue-dashboard"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "mrr-snapshots"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "servizi-fatturato"] });
  };

  const tabParam = searchParams.get("tab");
  const requestedTab: FatturatoTab = isValidTab(tabParam) ? tabParam : "revenue";

  const tabs = [
    {
      id: "revenue" as const,
      label: "Ricavi",
      icon: LineChartIcon,
      show: permissions.billing_read,
      description: "Quanto entra ogni mese dagli abbonamenti",
    },
    {
      id: "servizi" as const,
      label: "Servizi",
      icon: PackageIcon,
      show: permissions.billing_read,
      description: "Fatturato e incassato dei servizi (consulenze, agenzia, performance)",
    },
    {
      id: "piani" as const,
      label: "Piani",
      icon: CreditCard,
      show: permissions.can_manage_plans,
      description: "Piani e prezzi",
    },
    {
      id: "fatture" as const,
      label: "Fatture",
      icon: FileText,
      show: permissions.billing_read,
      description: "Abbonamenti e ricariche pagate dalle aziende",
    },
    {
      id: "promo" as const,
      label: "Promo",
      icon: Ticket,
      show: permissions.billing_write,
      description: "Codici sconto",
    },
    {
      id: "dunning" as const,
      label: "Recupero pagamenti",
      icon: Settings2,
      show: permissions.billing_write,
      description: "Solleciti a chi non ha pagato",
    },
  ].filter((t) => t.show);

  const activeTab: FatturatoTab = tabs.some((t) => t.id === requestedTab)
    ? requestedTab
    : (tabs[0]?.id ?? "revenue");

  // Nel menu Piani e Codici promo stanno in «Piani e prezzi», i solleciti in «Insoluti»: lì le schede sono quelle in alto
  // (SchedeVoce) e i numeri del fatturato non c'entrano.
  const daSola = DA_SOLE[activeTab];

  const handleTabChange = (tab: FatturatoTab) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (tab === "revenue") next.delete("tab");
        else next.set("tab", tab);
        return next;
      },
      { replace: true },
    );
  };

  // Un numero non letto è «—», mai zero. Il confronto è col mese scorso alla stessa data.
  const canale = (nome: string, icona: typeof CreditCard, valore: number | null | undefined, spiega: string, scorso?: number | null) => ({
    nome, icona, valore: valore == null ? "—" : fmtCurrency(valore),
    spiega: valore == null && !isLoading ? "Dato non disponibile: la lettura non è riuscita"
      : scorso == null ? spiega : `${spiega}. Il mese scorso alla stessa data: ${fmtCurrency(scorso)}`,
    variazione: variazioneSu(valore, scorso),
  });
  const cresce = andamento && !isError ? { testo: `${andamento.canone > 0 ? "+" : ""}${fmtCurrency(andamento.canone)}`, su: andamento.canone >= 0 } : undefined;
  const paganti = andamento ? ` · in un mese (dal ${formatDateIt(andamento.dal)}, a prezzi di listino) ${andamento.paganti > 0 ? "+" : ""}${andamento.paganti} paganti` : " · confronto col mese scorso non ancora disponibile";
  const oppure = (v: string | undefined) => v ?? "—";

  return (
    <PaginaAzienda titolo={daSola ?? "Fatturato"} icona={tabs.find((t) => t.id === activeTab && daSola)?.icon ?? Wallet}
      azioni={!daSola && <>
        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => navigate("/admin/insoluti")}><AlertCircle />Insoluti</Button>
        <BottoneAggiorna inCorso={isFetching} onClick={aggiorna} />
      </>}
      schede={{ label: "Sezioni fatturato", voci: tabs.filter((t) => (daSola ? t.id === activeTab : !DA_SOLE[t.id])).map(({ id, label, icon, description }) => ({ id, label, icon, title: description })), scelta: activeTab, onCambia: (id) => handleTabChange(id as FatturatoTab) }}>
      <TabsContent value={activeTab} className="mt-0 space-y-3">
        {/* Ricavi per canale: sempre in vista, un numero per fonte di incasso. Ognuno porta alla sezione che lo spiega. */}
        {isError && !daSola && (
          <Avviso critico azioni={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={isFetching} onClick={() => void refetch()}>Riprova</Button>}>
            {snapshot ? "Aggiornamento non riuscito: sono gli ultimi numeri letti." : "I ricavi non sono stati letti: i numeri mancanti sono segnati con «—»."}
          </Avviso>
        )}
        {!daSola && <NumeriPagina titolo="Ricavi per canale" inAttesa={isLoading} numeri={[
          { ...canale("Abbonamenti", CreditCard, snapshot?.mrr, `Canoni al mese, dai piani delle aziende paganti (${oppure(snapshot?.payingCount.toString())})${paganti}`), dettaglio: "al mese", variazione: cresce, onClick: activeTab === "revenue" ? undefined : () => handleTabChange("revenue") },
          { ...canale("Servizi", PackageIcon, snapshot?.serviziMese, "Incassato questo mese dai clienti dei servizi, dai pagamenti registrati", prima?.servizi), onClick: tabs.some((t) => t.id === "servizi") && activeTab !== "servizi" ? () => handleTabChange("servizi") : undefined },
          { ...canale("Add-on", Ticket, snapshot?.addonMese, "SMS, WhatsApp ed email pagati questo mese dalle aziende", prima?.addon), to: "/admin/fatturato?vista=servizi-extra" },
          { ...canale("Render e AI", Sparkles, snapshot?.renderAiMese, "Consumi di render e AI pagati questo mese dalle aziende", prima?.renderAi), to: "/admin/fatturato?vista=servizi-extra" },
          {
            nome: "Da incassare", icona: AlertCircle, to: "/admin/insoluti",
            valore: insoluti.isPending ? "…" : insoluti.isError ? "—" : formatInsolutiEuro(insoluti.data.cents),
            spiega: insoluti.isError ? "Dato non disponibile: la lettura non è riuscita" : `Fatture di abbonamento non pagate${insoluti.data ? `: ${insoluti.data.aziende} ${insoluti.data.aziende === 1 ? "azienda" : "aziende"}` : ""}. Apre Insoluti`,
            tono: insoluti.data && insoluti.data.cents > 0 ? "critico" as const : undefined,
          },
        ]} />}

        {/* Solo in Ricavi, e solo nella prima vista: nelle altre spingerebbe in basso quello che si è aperto. */}
        {activeTab === "revenue" && !searchParams.get("vista") && (
          <section aria-label="Andamento dei ricavi ricorrenti" className="rounded-xl border bg-card p-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
              <h2 className="text-sm font-semibold text-foreground" title="Ultima rilevazione di ogni mese, fino a 12 mesi">Canoni per mese</h2>
              {[["#3b82f6", "Stripe"], ["#f97316", "Dai piani"], ["#64748b", "Aziende su Stripe"]].map(([colore, nome]) => (
                <span key={nome} className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-full dark:ring-1 dark:ring-white/40" style={{ background: colore }} />{nome}</span>
              ))}
              <dl className="flex flex-wrap gap-x-5 gap-y-1 sm:ml-auto">
                {[
                  { nome: "In un anno", valore: oppure(snapshot && fmtCurrency(snapshot.arr)), spiega: "Canoni di adesso × 12 mesi (ARR)" },
                  { nome: "Ricavo medio", valore: oppure(snapshot && fmtCurrency(snapshot.arpu)), spiega: "Al mese per azienda pagante" },
                  { nome: "Aziende con accesso", valore: oppure(snapshot && `${snapshot.accessActiveCompanies} su ${snapshot.totalCompanies}`), spiega: snapshot ? `Con accesso su registrate · ${Math.max(0, snapshot.accessActiveCompanies - snapshot.payingCount)} non pagano` : undefined },
                  { nome: "Non pagato", valore: oppure(snapshot && fmtCurrency(snapshot.excludedMrr)), spiega: "Prezzo di listino delle aziende con accesso che non pagano: non è nei ricavi" },
                ].map(({ nome, valore, spiega }) => (
                  <div key={nome} title={spiega} className="flex items-baseline gap-1.5"><dt>{nome}</dt><dd className="font-semibold tabular-nums text-foreground">{isLoading ? "…" : valore}</dd></div>
                ))}
              </dl>
            </div>
            <div className="mt-2 h-56">
            {isLoading ? (
              <div className="flex h-full items-end gap-2 px-2 pb-4">
                {[60, 92, 48, 130, 78, 155, 105, 184].map((height, index) => (
                  <Skeleton key={index} className="flex-1 rounded-t-md" style={{ height }} />
                ))}
              </div>
            ) : isError && !snapshot ? (
              <p className="grid h-full place-items-center text-sm text-muted-foreground">Andamento non disponibile</p>
            ) : snapshot?.chartError ? (
              <div className="grid h-full place-items-center text-center">
                <div>
                  <p className="text-sm font-medium text-foreground">Andamento non caricato</p>
                  <button
                    type="button"
                    onClick={() => void refetch()}
                    className="mt-2 text-xs font-medium underline underline-offset-2"
                  >
                    {isFetching ? "Ricarico…" : "Riprova"}
                  </button>
                </div>
              </div>
            ) : (snapshot?.chart.length ?? 0) === 0 ? (
              <div className="grid h-full place-items-center text-center">
                <div>
                  <p className="text-sm font-medium text-foreground">Ancora nessuna rilevazione</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    I canoni si rilevano una volta al giorno: la prima arriva entro domani.
                  </p>
                </div>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={snapshot?.chart ?? []} margin={{ top: 8, right: 2, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="mese" tickLine={false} axisLine={false} fontSize={11} stroke="#64748b" />
                  <YAxis
                    yAxisId="money"
                    tickLine={false}
                    axisLine={false}
                    fontSize={10}
                    stroke="#94a3b8"
                    tickFormatter={(value) => formatMrrAxis(Number(value))}
                  />
                  <YAxis
                    yAxisId="count"
                    orientation="right"
                    tickLine={false}
                    axisLine={false}
                    fontSize={10}
                    stroke="#94a3b8"
                    allowDecimals={false}
                  />
                  <RechartsTooltip
                    cursor={{ fill: "rgba(15, 23, 42, 0.04)" }}
                    contentStyle={{
                      borderRadius: 12,
                      border: "1px solid #e2e8f0",
                      boxShadow: "0 12px 30px rgba(15, 23, 42, 0.12)",
                    }}
                    formatter={(value, name) => {
                      if (name === "aziende") return [Number(value).toLocaleString("it-IT"), "Aziende su Stripe"];
                      return [
                        Number(value).toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }),
                        name === "mrrStripe" ? "Canoni su Stripe" : "Canoni dai piani",
                      ];
                    }}
                  />
                  <Bar yAxisId="money" dataKey="mrrStripe" fill="#3b82f6" radius={[4, 4, 0, 0]} barSize={14} />
                  <Bar yAxisId="money" dataKey="mrrInterno" fill="#f97316" radius={[4, 4, 0, 0]} barSize={14} />
                  <Line yAxisId="count" type="monotone" dataKey="aziende" stroke="#64748b" strokeWidth={2} dot={{ r: 3 }} />
                </ComposedChart>
              </ResponsiveContainer>
            )}
            </div>
          </section>
        )}

        <Suspense fallback={<HubTabSkeleton />}>
          {activeTab === "revenue" && <AdminRevenueDashboard />}
          {activeTab === "servizi" && <ServiziFatturatoTab />}
          {activeTab === "piani" && <SubscriptionPlans />}
          {activeTab === "fatture" && <AdminInvoiceHistory />}
          {activeTab === "promo" && <PromoCodes />}
          {activeTab === "dunning" && <AdminDunningConfig />}
        </Suspense>
      </TabsContent>
    </PaginaAzienda>
  );
}

function HubTabSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-[50px] w-full rounded-xl" />
      <Skeleton className="h-72 w-full" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}
